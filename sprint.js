/* ─────────────────────────────────────────────────────────────────────────────
   A SPRINT É DO PM/PO — e ela passa a ser ESCOLHIDA, não deduzida.

   ═══════════════════════════════════════════════════════════════════════════
   O QUE MUDA, E POR QUE ISTO PRECISOU DE UM ARQUIVO.

   "Toda task aberta pelo dev deverá cair em backlog fora da sprint, dentro da
    sprint apenas demandas que o PM/PO repassar. Backlog da sprint ficará
    disponível para os devs, apenas o que o PO informar que faz parte da SPRINT."

   Hoje a sprint NÃO É ESCOLHIDA POR NINGUÉM. O `sprint` do card é um rótulo
   DERIVADO: `sprintDeData(inicio) || sprintDeData(entrega)` no gantt, recalculado
   a cada gravação. O `capacidade.js` registra o mesmo achado com todas as letras
   — "ele nunca é editado por tela nenhuma (zero eventos de mudança de `sprint` na
   base)".

   ISSO FAZ A PERGUNTA NOVA SER IMPOSSÍVEL DE RESPONDER. "Está na sprint porque o
   PO pôs" e "está na sprint porque alguém digitou uma data" são afirmações
   diferentes, e o campo derivado só sabe dizer a segunda. Um dev que abrisse uma
   task com `inicio` de hoje entraria na sprint corrente sozinho, sem nenhuma
   decisão de ninguém — que é exatamente o que a regra proíbe.

   Então nasce um campo CARIMBADO, `sprint_po`, pela mesma razão que
   `pontos_planejados` é carimbado e não lido de `poker_pontos` no fim do mês
   (ver o cabeçalho do `capacidade.js`): um valor derivado reescreve o passado
   toda vez que a origem dele muda. Mover o prazo de uma demanda não pode mudar
   a sprint em que o PO a colocou — senão "o que foi combinado para esta semana"
   vira "o que sobrou depois da última edição de data".

   `sprint` CONTINUA EXISTINDO e continua derivado. Ele é o rótulo de leitura do
   gantt e dos filtros, e 1089 demandas o carregam. Quem pergunta "esta demanda
   foi repassada para a sprint?" pergunta aqui; quem pergunta "em que semana cai
   a data dela?" continua perguntando ao gantt. São perguntas diferentes e
   passaram a precisar de respostas diferentes.

   ═══════════════════════════════════════════════════════════════════════════
   VAZIO É BACKLOG, e é por isso que não há campo "fora da sprint".

   Um booleano `na_sprint` ao lado de `sprint_po` seria um segundo lugar para a
   mesma verdade, e dois lugares divergem: `na_sprint: true` com `sprint_po: ''`
   não tem leitura possível. Sem sprint carimbada, a demanda está no backlog —
   e é o estado em que TODAS as 1089 demandas da base começam, sem migração
   nenhuma e sem nada aparecer na sprint por engano no dia 1º.

   ═══════════════════════════════════════════════════════════════════════════
   O HISTÓRICO EXISTE PORQUE "ENTROU ATRASADA" É UMA PERGUNTA SOBRE O PASSADO.

   "Caso a demanda pule para a próxima sprint, entrará atrasada."

   Saber isso exige saber em quantas sprints ela já esteve, e o campo corrente só
   sabe a última. `sprint_po_historico` guarda a sequência — primeira entrada
   mais os repasses seguintes. Quem está na segunda sprint em diante entrou
   atrasado, e `pulos(m)` diz quantas vezes.

   NÃO É O `rolagemDeSprint` DO `capacidade.js`. Aquele deduz pulos pela mudança
   da data de `entrega`, que era a única pista que existia quando ninguém
   escolhia sprint. Este é o registro do ato: o PO moveu a demanda de S1 para S2,
   e isso ficou escrito. Os dois vão conviver enquanto houver base anterior a
   novembro — o derivado responde pelo passado, este responde daqui para a frente.
   ───────────────────────────────────────────────────────────────────────────*/
(function (raiz) {
  'use strict';

  /* O FORMATO DO RÓTULO é o que `sprintDeData` (gantt.html) produz: `S2-11-2026`.
     Conferir aqui não é paranoia — o campo `sprint` antigo era texto livre e com
     ONZE preenchimentos à mão já tinha duas grafias na base ('S1-08-2026' e
     'S1-08-26'), que são duas linhas para a mesma sprint em qualquer relatório.
     O campo novo nasce fechado para esse defeito não nascer junto. */
  /* ═══ E O MÊS E O ÍNDICE SÃO CONFERIDOS, não só a forma ═══════════════════
   *
   * Era `/^S\d-\d{2}-\d{4}$/`, que aceita `S9-99-9999`. ACHADO SABOTANDO: a
   * sabotagem tirou a guarda de `sprintAnterior` e eu fui procurar um rótulo
   * que a exercitasse — e descobri que um rótulo MALFORMADO passava no
   * validador e DERRUBAVA a tela: mês 99 faz `Date.UTC(ano, 98, 0)` virar uma
   * data impossível, e `toISOString` lança `RangeError` dentro de
   * `sprintsDoMes`. Todo lugar que monta a lista de sprints morre junto.
   *
   * E ISSO ERA ALCANÇÁVEL: `sprint_po` é gravado depois de passar por este
   * mesmo regex (no módulo e no Worker), então um pedido forjado com
   * `S9-99-9999` entrava na base e quebrava o Admin, o Gantt e o painel do dev
   * de todo mundo — sem erro nenhum apontando a causa.
   *
   * O índice vai até 5 porque um mês cabe em cinco segundas-feiras, e não em
   * seis (está medido no comentário de `semanasDoMes`, no gantt). */
  var ROTULO = /^S[1-5]-(0[1-9]|1[0-2])-\d{4}$/;

  function txt(v) { return String(v == null ? '' : v).trim(); }
  function iso(v) {
    var s = txt(v).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  function rotuloValido(s) { return ROTULO.test(txt(s)); }

  /* ═══ O RÓTULO CURTO — `S1-10`, e só para a TELA ══════════════════════════
   *
   * "Add uma marcação na task de qual sprint ela faz parte: S1-10, S2-10…"
   *
   * O ANO SAI DA TELA E NUNCA DO DADO. `sprint_po` continua gravando
   * `S1-10-2026` inteiro, e esta função só encurta na hora de desenhar.
   *
   * Guardar `S1-10` seria o defeito de verdade: a primeira sprint de outubro de
   * 2026 e a de 2027 passariam a ser a MESMA string. Qualquer relatório que
   * agrupe por sprint somaria os dois anos numa linha só, e "quanto o time
   * entregou na S1-10" deixaria de ter resposta. É o mesmo tipo de colisão que
   * o campo antigo já tinha com duas grafias ('S1-08-2026' e 'S1-08-26') —
   * duas linhas para a mesma sprint —, só que ao contrário: uma linha para
   * duas sprints, que é pior, porque não dá nem para separar depois.
   *
   * O ANO CONTINUA À MÃO no `title` do chip. Quem precisar dele passa o mouse;
   * quem está varrendo o quadro lê `S1-10` e segue.                          */
  function rotuloCurto(s) {
    var t = txt(s);
    return rotuloValido(t) ? t.slice(0, 5) : t;
  }

  /* ═══ QUAIS SPRINTS EXISTEM NUM MÊS ═══════════════════════════════════════
   *
   * O PO precisa ESCOLHER uma sprint, e para escolher precisa da lista. Ela só
   * existia dentro do `gantt.html`, montada por `semanasDoMes` +
   * `getWorkingDaysOfMonth` + `sprintDeData` — três funções que dependem do
   * `state` daquela tela.
   *
   * REESCREVER A CONTA AQUI SERIA O ERRO CONHECIDO. O comentário do
   * `sprintDeData` registra o que acontece quando duas contas de semana convivem:
   * "SETE dos 21 dias úteis de setembro de 2026 davam um rótulo no card que
   * discordava da coluna logo acima dele (...) Dois números para a mesma sprint,
   * na mesma tela, e nada dizendo qual acreditar."
   *
   * Então a conta vem para cá inteira, e há invariante que roda ESTA e a do
   * gantt lado a lado, DIA A DIA, por dois anos de calendário. Divergiram em um
   * dia, o teste acusa.
   *
   * SEMANA DE SEGUNDA A DOMINGO, e não índice de semana do calendário: é como o
   * time fala de semana. Feriado sai dos dias, como no gantt — a sprint que o
   * contém tem um dia útil a menos, e a capacidade desloca junto.
   *
   * A LISTA DE FERIADOS É OPCIONAL, pela mesma razão de `diasUteisNaArea` em
   * `prazo.js`: quem a tem passa, quem não a tem conta segunda a sexta. Aqui a
   * diferença é ainda menor — um feriado só muda o RÓTULO se apagar uma semana
   * inteira do mês, o que exigiria cinco feriados seguidos.                   */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /** A SEGUNDA-FEIRA DA SEMANA DE UMA DATA. É a chave que agrupa os dias.
   *  Em UTC a partir das partes: `new Date('2026-09-08')` volta 07/09 no fuso do
   *  Brasil, e um dia aqui muda a semana inteira de uma demanda. */
  function segundaDaSemana(s) {
    var p = iso(s).split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    // getUTCDay(): 0 = domingo, e o domingo pertence à semana que COMEÇOU na
    // segunda anterior — por isso ele volta seis dias, e não zero.
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }

  /** Os dias ÚTEIS de um mês (`mes` de 1 a 12), em ISO. */
  function diasUteisDoMes(ano, mes, feriados) {
    /* CINTO ALÉM DO SUSPENSÓRIO. O regex acima já barra mês fora de 1–12, mas
       esta função é exportada e um chamador futuro pode passar qualquer coisa —
       e o preço de não conferir é `toISOString` lançando `RangeError` no meio
       de um render, que derruba a tela inteira em vez de devolver nada. */
    if (!isFinite(ano) || !isFinite(mes) || mes < 1 || mes > 12) return [];
    var fer = {};
    (feriados || []).forEach(function (f) {
      fer[iso(f && typeof f === 'object' ? f.data : f)] = true;
    });
    var ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    var out = [];
    for (var d = 1; d <= ultimo; d++) {
      var dt = new Date(Date.UTC(ano, mes - 1, d));
      var dow = dt.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      var s = dt.toISOString().slice(0, 10);
      if (fer[s]) continue;
      out.push(s);
    }
    return out;
  }

  /** AS SPRINTS DE UM MÊS: `{ rotulo, de, ate, dias }`, em ordem. */
  function sprintsDoMes(ano, mes, feriados) {
    var dias = diasUteisDoMes(ano, mes, feriados);
    var grupos = [], atual = null, chave = '';
    dias.forEach(function (s) {
      var k = segundaDaSemana(s);
      if (k !== chave) { atual = []; grupos.push(atual); chave = k; }
      atual.push(s);
    });
    return grupos.map(function (g, i) {
      return { rotulo: 'S' + (i + 1) + '-' + pad2(mes) + '-' + ano,
               de: g[0], ate: g[g.length - 1], dias: g.length };
    });
  }

  /** O RÓTULO DA SPRINT EM QUE UMA DATA CAI.
   *
   *  O desempate de fim de semana / feriado é o MESMO do gantt: cai na sprint
   *  que COMEÇA depois dela; se não houver, na última. Uma entrega marcada num
   *  sábado não pode receber rótulo diferente conforme a tela que a desenha. */
  function rotuloDeData(s, feriados) {
    var dia = iso(s);
    if (!dia) return '';
    var sp = sprintsDoMes(+dia.slice(0, 4), +dia.slice(5, 7), feriados);
    if (!sp.length) return '';
    for (var i = 0; i < sp.length; i++) {
      if (dia >= sp[i].de && dia <= sp[i].ate) return sp[i].rotulo;
    }
    for (var j = 0; j < sp.length; j++) if (sp[j].de > dia) return sp[j].rotulo;
    return sp[sp.length - 1].rotulo;
  }

  /** A FAIXA DE DATAS DE UMA SPRINT: `{ de, ate }`, ou `null`. */
  function faixaDaSprint(rotulo, feriados) {
    var r = txt(rotulo);
    if (!rotuloValido(r)) return null;
    var achou = null;
    sprintsDoMes(+r.slice(6, 10), +r.slice(3, 5), feriados).forEach(function (s) {
      if (s.rotulo === r) achou = { de: s.de, ate: s.ate };
    });
    return achou;
  }

  /** A SPRINT ANTERIOR A ESTA, atravessando a virada do mês e do ano.
   *
   *  NÃO É `S(n-1)`: a anterior à `S1-01-2027` é a última de dezembro de 2026, e
   *  decrementar o índice daria `S0-01-2027`, que não existe. A conta vai ao
   *  calendário do mês anterior e pega a última sprint dele — que é a única
   *  forma de a comparação "contra a sprint passada" não quebrar duas vezes por
   *  ano. */
  /*  SEM GUARDA DE `rotuloValido` AQUI, e isso é deliberado — leia antes de
   *  "corrigir". Ela existia, e a sabotagem provou que era decoração: removi o
   *  ramo e NENHUMA invariante mudou de resultado.
   *
   *  O motivo é que a proteção de verdade mora em `diasUteisDoMes`, que recusa
   *  mês fora de 1–12 e devolve lista vazia. Qualquer rótulo torto chega lá
   *  pelas duas pontas desta função e sai como `''` de qualquer jeito — com a
   *  vantagem de proteger TODOS os chamadores, e não só este.
   *
   *  Ramo que não altera saída ensina a regra errada a quem lê depois.       */
  function sprintAnterior(rotulo, feriados) {
    var r = txt(rotulo);
    var n = +r.slice(1, 2), mes = +r.slice(3, 5), ano = +r.slice(6, 10);
    if (n > 1) {
      var mesmas = sprintsDoMes(ano, mes, feriados);
      return mesmas[n - 2] ? mesmas[n - 2].rotulo : '';
    }
    var pm = mes === 1 ? 12 : mes - 1;
    var pa = mes === 1 ? ano - 1 : ano;
    var antes = sprintsDoMes(pa, pm, feriados);
    return antes.length ? antes[antes.length - 1].rotulo : '';
  }

  /** A SPRINT DE HOJE — a que o painel do dev abre por padrão. */
  function sprintCorrente(hoje, feriados) {
    return rotuloDeData(iso(hoje) || new Date().toISOString().slice(0, 10), feriados);
  }

  /** A JANELA DO DEV (03/12/2026): "os devs tenham visão da sprint atual,
   *  anterior e a próxima, caso queiram antecipar algo ou fechar algo da
   *  anterior caso a sprint ainda esteja aberta". O padrão do filtro de sprint
   *  do painel do dev e do Quadro. A anterior só entra enquanto não foi
   *  fechada; a próxima entra sempre (o sem dono dela segue escondido até o
   *  PM/PO iniciá-la — `escondidaDoTime`). */
  function janelaDoDev(dados, hoje, feriados) {
    var a = sprintCorrente(hoje, feriados);
    if (!a) return [];
    var ant = sprintAnterior(a, feriados), prox = sprintSeguinte(a, feriados), l = [];
    if (ant && !estaFechada(dados, ant)) l.push(ant);
    l.push(a);
    if (prox) l.push(prox);
    return l;
  }

  /** A SPRINT EM QUE O PM/PO PÔS ESTA DEMANDA. String vazia = backlog. */
  function doPO(m) {
    var s = txt((m || {}).sprint_po);
    return rotuloValido(s) ? s : '';
  }

  /* ═══ A TRILHA: CADA TIME COM A SUA CONTA ═════════════════════════════════
   *
   * "Itens marcados com DADOS/BI deverão ter sua sprint contabilizada a parte.
   *  Da mesma forma criar uma nova marcação para SALES OPS e ao marcar a
   *  contabilização da sprint será a parte."
   *
   * A SPRINT É UMA SÓ — calendário, início e fechamento valem para todos. O que
   * se separa é a CONTA: o placar, o ranking e a lista de risco de cada trilha
   * só enxergam as demandas dela. Por isso a trilha é um RECORTE de quem
   * consulta (`demandasDaSprint(dados, r, trilha)`), e não uma mudança em quem
   * conta: o denominador continua vindo do histórico, como sempre.
   *
   * SALES OPS DEIXOU DE SER TRILHA (30/12/2026): "retire a exclusividade sales,
   * eles passam a ser devs". A demanda antiga com a marca `sales_ops` conta em
   * Tecnologia, inclusive na foto das sprints já fechadas.                   */
  var TRILHAS = [
    { k: 'tecnologia', nome: 'Tecnologia', icone: '<i class="axi axi-laptop"></i>' },
    { k: 'dados_bi', nome: 'Dados/BI', icone: '<i class="axi axi-chart"></i>' },
  ];

  function trilhaDe(m) {
    if (m && m.dados_bi) return 'dados_bi';
    return 'tecnologia';
  }

  /** `trilha` vazia ou ausente = todas, o comportamento de sempre. */
  function daTrilha(m, trilha) {
    var t = txt(trilha);
    return !t || trilhaDe(m) === t;
  }

  /* ═══ AUDAXAUTO: FORA DA SPRINT (04/12/2026) ══════════════════════════════
   *
   * "Tasks do AudaxAuto não devem ser contabilizadas nas sprints. Quando
   *  marcado AudaxAuto, dar liberdade de finalizar ou movimentar sem a marcação
   *  da sprint." A marca é o TEMA ou o PROJETO AudaxAuto (decisão do Fernando:
   *  "tema ou projeto") — hoje o tema Auto e o projeto EP-011 AudaxAuto.
   *
   * DUAS CONSEQUÊNCIAS:
   *   - MOVER: a trava de sprint (`travaDeAlocacao`) não vale para elas, em
   *     nenhuma etapa e para nenhum papel. O Worker repete a lista
   *     (`TEMAS_SEM_SPRINT` / `PROJETOS_SEM_SPRINT`) e há invariante conferindo.
   *   - CONTAR: saem do placar, do ranking, da capacidade, do balanço e do
   *     transbordo — mas SÓ das sprints a partir da S1-12-2026, a corrente na
   *     decisão ("só daqui para frente"): sprint fechada mantém o número que
   *     teve. Uma que ainda tenha o carimbo da sprint continua mostrando o
   *     carimbo; ele só não pesa na conta.
   *
   * POR ID, E NÃO POR NOME: renomear o tema não pode abrir nem fechar a porta. */
  var TEMAS_SEM_SPRINT = ['mvvalh3cantyz'];           // tema "Auto"
  var PROJETOS_SEM_SPRINT = ['prj-mumpeiq0-bkq6r'];   // projeto "AudaxAuto" (EP-011)
  var SEM_SPRINT_DESDE = 'S1-12-2026';

  /* ÉPICO FORA DA SPRINT (08/12/2026): "O Épico não deverá ser contabilizado
   * diretamente em nenhuma Sprint. A referência para contabilização será sempre
   * a Sprint configurada em cada subtask" e "permitir o encerramento do Épico
   * sem a necessidade de vinculá-lo diretamente a uma Sprint". Mesma porta do
   * AudaxAuto para MOVER; para CONTAR, o épico sai de toda sprint, inclusive
   * das anteriores (ele não tem pontos próprios: o que ele somaria já está nas
   * subtasks). A condição de encerrar (toda subtask numa sprint) é do
   * `VINCULO.encerraEpico`, cobrada nas ações e no Worker. */
  function ehEpico(m) { return !!m && m.epico === true; }

  function livreDeSprint(m) {
    if (ehEpico(m)) return true;
    return !!m && (TEMAS_SEM_SPRINT.indexOf(txt(m.tema_id)) >= 0 ||
                   PROJETOS_SEM_SPRINT.indexOf(txt(m.projeto_id)) >= 0);
  }

  /** A demanda entra na conta DESTA sprint? Só a do AudaxAuto, e só da
   *  S1-12-2026 em diante, fica de fora. */
  function contaNaSprint(m, rotulo) {
    if (ehEpico(m)) return false;
    // Reaberta depois do fechamento: conta só na flutuante "<sprint> fora do prazo" (placarForaDoPrazo).
    if (reabertaDeOutra(m, rotulo)) return false;
    if (!livreDeSprint(m)) return true;
    var r = txt(rotulo);
    return !!r && chaveOrdem(r) < chaveOrdem(SEM_SPRINT_DESDE);
  }

  /** Está fora de qualquer sprint — é o estado em que toda demanda começa, e o
   *  estado em que toda task aberta pelo dev tem de nascer. */
  function foraDaSprint(m) { return doPO(m) === ''; }

  /** Esta demanda faz parte DESTA sprint? É a pergunta que o painel do dev faz
   *  para montar o backlog da sprint — e ela nunca olha data, só o carimbo. */
  function naSprint(m, sprint) {
    var s = txt(sprint);
    return !!s && doPO(m) === s;
  }

  /** As demandas que o PO liberou para uma sprint. É a lista que o dev vê. */
  function daSprint(lista, sprint) {
    return (lista || []).filter(function (m) { return naSprint(m, sprint); });
  }

  function historico(m) {
    var h = (m || {}).sprint_po_historico;
    return Array.isArray(h) ? h.filter(Boolean) : [];
  }

  /** As entradas do histórico que são ENTRADA em sprint.
   *
   *  O histórico também guarda as SAÍDAS — a demanda que o fechamento devolveu
   *  ao backlog entra aqui com `sprint: ''` e o motivo, para a pergunta "por que
   *  ela saiu?" ter resposta no próprio card. Mas sair não é rolar, e contá-la
   *  como pulo faria a devolvida ao backlog aparecer "atrasada 1×" — que é
   *  dizer o contrário do que aconteceu. */
  function entradas(m) {
    return historico(m).filter(function (e) { return txt(e && e.sprint) !== ''; });
  }

  /** QUANTAS VEZES A DEMANDA FOI REPASSADA DEPOIS DA PRIMEIRA. Zero para quem
   *  está na sprint em que entrou.
   *
   *  SO O FECHAMENTO CONTA PULO (22/12/2026): "eu mesmo editei a sprint e
   *  apareceu o salto, nao deveria quando eu programo, apenas no fechamento da
   *  sprint". Programar (trocar a sprint na mao, ir e voltar) nao e rolar. O
   *  fechamento marca a entrada que grava (`fechamento`: a sprint fechada); de
   *  PULO_SO_NO_FECHAMENTO_DESDE em diante, so essa conta. O que entrou antes
   *  segue contando como sempre: apagar repasses que ja aconteceram seria mentir
   *  para tras. */
  var PULO_SO_NO_FECHAMENTO_DESDE = '2026-12-22';
  function contaComoPulo(e) {
    if (!e) return false;
    if (txt(e.fechamento)) return true;
    // Sem data e registro antigo (de antes do carimbo): conta, como sempre contou.
    var dia = iso(e.em);
    return !dia || dia < PULO_SO_NO_FECHAMENTO_DESDE;
  }
  function pulos(m) {
    var e = entradas(m);
    var n = 0;
    for (var i = 1; i < e.length; i++) if (contaComoPulo(e[i])) n++;
    return n;
  }

  /** ENTROU ATRASADA: já esteve em outra sprint antes desta.
   *
   *  Lê o HISTÓRICO e não compara rótulos de sprint entre si. Comparar 'S4-11'
   *  com 'S1-12' exigiria saber que dezembro vem depois de novembro a partir de
   *  duas strings — e a virada de ano ('S4-12-2026' → 'S1-01-2027') é onde essa
   *  conta erra de um ano inteiro. O registro do ato não tem esse problema. */
  function entrouAtrasada(m) { return pulos(m) > 0; }

  /** A SPRINT EM QUE ELA ENTROU DA PRIMEIRA VEZ — o compromisso original. */
  function sprintDeOrigem(m) {
    var h = entradas(m);
    return h.length ? txt(h[0].sprint) : '';
  }

  /** OS FERIADOS DA TELA, para o chip achar a sprint de hoje e a anterior.
   *  admin e dev guardam em `state.feriados` (um `let` de topo, visível aqui na
   *  hora da chamada). Fora delas (teste, node), sem feriado: o rótulo da
   *  sprint só muda com feriado em segunda-feira, e o chip segue válido. */
  function feriadosDaTela() {
    try {
      /* global state */
      return (typeof state !== 'undefined' && state && Array.isArray(state.feriados)) ? state.feriados : [];
    } catch (e) { return []; }
  }

  /** QUANTAS SPRINTS A DEMANDA PULOU desde o compromisso original (20/12/2026):
   *  "Traga TAG mais clara e com a quantidade de sprints que foram puladas".
   *
   *  CONTA NO CALENDÁRIO, da sprint de origem até a atual, e não só os
   *  repasses: uma demanda repassada direto da S1 para a S3 pulou DUAS sprints
   *  com um repasse só, e "pulou 1" esconderia a S2 que passou sem ela.
   *  Se a origem não for achada andando para trás (rótulo torto, ou demanda
   *  trazida para uma sprint ANTERIOR), fica a contagem de repasses. */
  /* A CONTA PARA NO ULTIMO PULO DE VERDADE (23/12/2026, AX-2462): "quando eu
     troco a sprint ele ainda contabiliza o saldo". O pulo do fechamento levou a
     demanda da S3 para a S4; trocar depois para a S5 na mao e programar, mas a
     conta no calendario ia da origem ate a sprint ATUAL e virava "veio da S4 ·
     pulou 2". Agora vai da origem ate a sprint em que o ultimo pulo que conta
     a deixou, e o "de onde" e a sprint de antes desse pulo. */
  function ultimoPulo(m) {
    var e = entradas(m);
    for (var i = e.length - 1; i >= 1; i--) {
      if (!contaComoPulo(e[i])) continue;
      var para = txt(e[i].sprint), de = '';
      for (var j = i - 1; j >= 0; j--) { var sj = txt(e[j].sprint); if (sj && sj !== para) { de = sj; break; } }
      return { para: para, de: de };
    }
    return null;
  }
  function sprintsPuladas(m, feriados) {
    var n = pulos(m);
    if (!n) return 0;
    var up = ultimoPulo(m);
    var atual = (up && up.para) || doPO(m), orig = sprintDeOrigem(m);
    if (!rotuloValido(atual) || !rotuloValido(orig) || orig === atual) return n;
    var fer = feriados || feriadosDaTela();
    var r = atual, k = 0;
    while (k < 60 && r && r !== orig) { r = sprintAnterior(r, fer); k++; }
    return r === orig ? k : n;
  }

  /** DE ONDE ELA VEIO NO ÚLTIMO PULO: a sprint de antes da atual na trilha. */
  function sprintDeOnde(m) {
    var up = ultimoPulo(m);
    if (up && up.de) return up.de;
    var atual = doPO(m), e = entradas(m);
    for (var i = e.length - 1; i >= 0; i--) {
      var s = txt(e[i].sprint);
      if (s && s !== atual) return s;
    }
    return '';
  }

  /** VEIO DA SPRINT PASSADA PARA A ATUAL: está na sprint de hoje e o último
   *  pulo saiu da sprint imediatamente anterior. É o transbordo que o PM/PO e
   *  o dev precisam ver primeiro na semana. */
  function veioDaPassada(m, hoje, feriados) {
    var atual = doPO(m);
    if (!rotuloValido(atual) || !pulos(m)) return false;
    var fer = feriados || feriadosDaTela();
    if (atual !== sprintCorrente(hoje, fer)) return false;
    var de = sprintDeOnde(m);
    return !!de && de === sprintAnterior(atual, fer);
  }

  /** A TRILHA DO CARD, para o `title`: "S1-12 (01/12, Fulano) → S2-12 → …". */
  function trilhaTexto(m) {
    var vistas = [];
    entradas(m).forEach(function (e) {
      var s = txt(e.sprint);
      if (vistas.length && vistas[vistas.length - 1].s === s) return;
      var dia = iso(e.em);
      vistas.push({ s: s, t: rotuloCurto(s) + (dia ? ' (' + dia.slice(8, 10) + '/' + dia.slice(5, 7) +
        (txt(e.por) ? ', ' + txt(e.por) : '') + ')' : ''), motivo: txt(e.motivo) });
    });
    var ult = '';
    for (var i = vistas.length - 1; i > 0; i--) if (vistas[i].motivo) { ult = vistas[i].motivo; break; }
    ult = ult.replace(/[.\s]+$/, '');
    return vistas.map(function (v) { return v.t; }).join(' → ') + (ult ? '. Último motivo: ' + ult : '');
  }

  /** A TAG DO PULO EM TEXTO PURO, para toda tela que desenha card (admin, dev
   *  e o app Axis). `null` quando a demanda não rolou. Uma regra só: o Axis
   *  tinha o próprio chip de sprint e continuou mostrando só "S4-12" depois
   *  que o admin e o dev ganharam a tag (visto no quadro em 20/12/2026).
   *    { veio, imediato, puladas, repasses, origem, de, atual,
   *      texto: 'veio da S3-12 · pulou 2 sprints', titulo: '…trilha…' } */
  function tagPulo(m, feriados) {
    var s = doPO(m), n = pulos(m);
    if (!s || !n) return null;
    var fer = feriados || feriadosDaTela();
    var pul = sprintsPuladas(m, fer);
    var orig = sprintDeOrigem(m), de = sprintDeOnde(m);
    var veio = veioDaPassada(m, null, fer);
    var imediato = !!de && de === sprintAnterior(s, fer);
    var txtPul = 'pulou ' + pul + (pul === 1 ? ' sprint' : ' sprints');
    var deOnde = imediato
      ? 'veio da ' + rotuloCurto(de) + (orig && orig !== de ? ' (desde ' + rotuloCurto(orig) + ')' : '')
      : 'desde ' + rotuloCurto(orig);
    return {
      veio: veio, imediato: imediato, puladas: pul, repasses: n,
      origem: orig, de: de, atual: s, deOnde: deOnde, pulou: txtPul,
      texto: deOnde + ' · ' + txtPul,
      titulo: 'Sprint ' + s + ' — ENTROU ATRASADA: compromisso original na ' + orig +
        ', ' + txtPul + ' (' + n + (n === 1 ? ' repasse' : ' repasses') + ')' +
        (veio ? '. Transbordou da sprint passada (' + de + ') para a atual' : '') +
        '. Trilha: ' + trilhaTexto(m) + '.'
    };
  }

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ═══ A COR DA SPRINT ══════════════════════════════════════════════════════
   *
   * "Em admin e gantt preciso ter uma diferenciação de itens por sprint."
   *
   * SEIS CORES EM RODÍZIO PELA ORDEM DO CALENDÁRIO, e não uma por S1…S5: com
   * cinco, a S5 de um mês e a S1 do seguinte podiam sair iguais lado a lado; com
   * seis e o índice corrido (ano, mês, semana), duas sprints vizinhas nunca
   * repetem — e o horizonte que o PO olha (a atual e as cinco seguintes) cabe
   * inteiro sem repetir.                                                     */
  var CORES_SPRINT = ['#22C55E', '#3B82F6', '#E8A33D', '#A855F7', '#EC4899', '#14B8A6'];

  function corDaSprint(rotulo) {
    var r = txt(rotulo);
    if (!rotuloValido(r)) return '';
    var i = ((+r.slice(6, 10)) * 12 + (+r.slice(3, 5))) * 5 + (+r.slice(1, 2));
    return CORES_SPRINT[i % CORES_SPRINT.length];
  }

  /** O `style` que pinta o card com a cor da sprint dele (`--sp-cor`). */
  function estiloSprint(m) {
    var c = corDaSprint(doPO(m));
    return c ? '--sp-cor:' + c + ';' : '';
  }

  /** O CHIP DA SPRINT, para o card do quadro.
   *
   *  MORA AQUI porque as duas telas o desenham — o quadro do PM/PO e o painel do
   *  dev. Escrito duas vezes, elas divergiriam no dia em que uma ganhasse o
   *  "entrou atrasada" e a outra não, e aí o dev e o PO leriam coisas diferentes
   *  sobre o mesmo card. É o mesmo motivo de `DEVOLUCAO.faixa`.
   *
   *  BACKLOG TAMBÉM DESENHA, e isso é deliberado. Um card sem chip se lê como
   *  "esqueceram de pôr o chip", não como "está fora da sprint" — e "fora da
   *  sprint" é justamente o estado que a regra nova criou e que precisa ser
   *  visível. Silêncio aqui seria o mesmo defeito do `semPontuar`.             */
  function badge(m, classe) {
    var s = doPO(m);
    var cls = classe || 'sp-chip';
    if (!s) {
      /* "FORA DA SPRINT", E NÃO "BACKLOG". A primeira versão escrevia Backlog,
         e isso só apareceu olhando o quadro montado: BACKLOG é o nome de uma
         COLUNA nas duas telas, e um card em "Em Andamento" com um chip escrito
         "Backlog" se lê como "este card está na coluna errada". O caso é comum
         e vai ficar mais: demanda de Sustentação começa sem sprint nenhuma
         (ver `travaDeAlocacao`), então ela vive em Em Andamento com este chip.
         O chip responde "em que sprint está?", e a resposta é "em nenhuma". */
      return '<span class="' + cls + ' sp-fora" title="Fora da sprint — o PM/PO ' +
             'ainda não a repassou para nenhuma semana."><i class="axi axi-clipboard"></i> Fora da sprint</span>';
    }
    /* CURTO NO CHIP, INTEIRO NO `title`. O quadro se lê de relance e o ano é a
       parte que nunca muda entre dois cards; no `title` ele volta, porque é lá
       que alguém vai conferir de qual outubro se está falando. */
    var curto = rotuloCurto(s);
    /* REABERTA DEPOIS DO FECHAMENTO (14/12/2026): está no quadro desta sprint,
       mas conta na flutuante "<sprint> fora do prazo" — ver `reabertaDe`. */
    var ra = reabertaDe(m);
    if (ra && reabertaDeOutra(m, s)) {
      return '<span class="' + cls + ' sp-cor" style="' + estiloSprint({ sprint_po: ra.sprint }) + '" title="' +
             esc('Entregue na ' + ra.sprint + ' e reaberta depois do fechamento (' + (ra.ultima_em || ra.em || '') + ')' +
                 (Number(ra.vezes) > 1 ? ', ' + ra.vezes + ' vezes' : '') + '. Está no quadro da ' + s +
                 ', mas conta em ' + rotuloCurto(ra.sprint) + ' fora do prazo, não nesta sprint.') +
             '"><i class="axi axi-alert"></i> ' + esc(rotuloCurto(ra.sprint)) + ' fora do prazo</span>';
    }
    /* LANCADO FORA DO PRAZO (06/11/2026): entrou na sprint depois de ela fechar,
       pela unica porta que o Worker deixa aberta. O chip diz isso, para o numero
       que mudou depois do fechamento nao parecer erro. */
    var lf = (m || {}).lancado_fora_do_prazo;
    if (lf && typeof lf === 'object' && txt(lf.sprint) === s) {
      return '<span class="' + cls + ' sp-cor" style="' + estiloSprint(m) + '" title="Sprint ' + esc(s) +
             ' — LANÇADO FORA DO PRAZO: registrado depois do fechamento' +
             (txt(lf.em) ? ', em ' + esc(lf.em) : '') + (txt(lf.por) ? ', por ' + esc(lf.por) : '') +
             '.">🏃 ' + esc(curto) + ' · lançado fora do prazo</span>';
    }
    var n = pulos(m);
    if (!n) {
      return '<span class="' + cls + ' sp-cor" style="' + estiloSprint(m) + '" title="Sprint ' + esc(s) +
             (txt((m || {}).sprint_po_por) ? ', repassada por ' + esc(m.sprint_po_por) : '') +
             '."><i class="axi axi-refresh"></i> ' + esc(curto) + '</span>';
    }
    /* A TAG DO PULO (20/12/2026): "deixe mais claro o que pulou de uma sprint
       p/ outra no card, principalmente da passada para atual". O chip passa a
       dizer, sem passar o mouse, DE ONDE veio e QUANTAS sprints pulou:
         ↪ S3-12 · veio da S2-12 · pulou 1 sprint   (transbordo da passada)
         ⟳ S3-12 · desde S1-12 · pulou 2 sprints     (rolou de mais longe)
       O transbordo da sprint passada para a de hoje ganha `sp-veio`, que as
       telas acendem mais forte: é o que precisa de atenção nesta semana.
       No `title`, a trilha inteira com data, quem repassou e o último motivo. */
    var tg = tagPulo(m);
    return '<span class="' + cls + ' sp-atrasada sp-cor' + (tg.veio ? ' sp-veio' : '') + '" style="' + estiloSprint(m) +
           '" title="' + esc(tg.titulo) +
           '"><i class="axi axi-refresh"></i> ' + (tg.veio ? '↪ ' : '') + esc(curto) + ' · ' + esc(tg.deOnde) +
           ' · <b>' + esc(tg.pulou) + '</b></span>';
  }

  /* ═══ A TRAVA DE ALOCAÇÃO — começar exige estar na sprint ═════════════════
   *
   * "Dentro da sprint apenas demandas que o PM/PO repassar."
   *
   * METADE DISSO JÁ ESTAVA FEITA, e vale separar porque muda o tamanho da
   * regra que falta:
   *
   *   pôr demanda numa sprint      → já travado (`travaSprintDoPO`, no Worker)
   *   mover para Planning/Planejado → já travado (`travaEtapaDoDev`)
   *   COMEÇAR o que o PO não liberou → é o que esta trava fecha
   *
   * É UMA TRANSIÇÃO SÓ: a entrada em `em_andamento`. Entregar nunca trava —
   * se o dev já está no trabalho, impedir a entrega deixa o trabalho preso sem
   * ninguém ganhar nada. E demanda que JÁ ESTÁ em andamento nunca é
   * reexaminada: a trava olha o movimento, e não o estado. Medido na base (158
   * vivas): 18 estão em andamento e NENHUMA tem sprint do PO — reexaminar o
   * estado congelaria as 18 no dia em que a regra subisse.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * SUSTENTAÇÃO PASSA, EVOLUÇÃO NÃO — decisão do Fernando.
   *
   * É a porta para o caso que toda trava de alocação encontra: bug em produção
   * às 2h, com o PM/PO dormindo. Sustentação começa sozinha; evolução espera.
   *
   * SEM TIPO CONTA COMO EVOLUÇÃO, e isso importa mais do que parece: 117 das
   * 158 demandas vivas não têm tipo nenhum (e 39 das 70 abertas). A porta só
   * abre para quem foi classificado — e é justamente por isso que ela não vira
   * um caminho de fuga largo. Quem precisa dela às 2h abre a demanda do
   * incidente escolhendo Sustentação, que é como um incidente nasce de verdade.
   *
   * E O TIPO PRECISOU DE TRAVA PRÓPRIA no Worker, senão esta aqui seria
   * decoração: o `dev-publish` recebe o estado inteiro montado no navegador, e
   * trocar `evolucao` por `sustentacao` no caminho abriria a porta de dentro.
   * É o mesmo buraco que as datas tinham antes de `travaDatasComprometidas`.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * DATADA, como as outras regras de novembro. Antes de 01/11 ela não existe —
   * e o PM/PO passa o backlog para as sprints antes disso (há repasse em lote
   * no Admin justamente para esse dia, e para os seguintes).               */
  var TRAVA_DESDE = '2026-11-01';

  /* ═══ REVISTO EM 29/10: "SPRINT DEVE SER OBRIGATÓRIA SEMPRE APÓS A PLANNING" ═
   *
   * Decisão do Fernando, e ela SUBSTITUI as duas acima:
   *
   *   - a porta da Sustentação FECHA. "Vale para todos": no incidente das 2h o
   *     PM/PO (ou um admin) põe a demanda na sprint atual com um clique antes de
   *     começar — o seletor oferece a atual em primeiro lugar.
   *   - a trava deixa de guardar só `em_andamento` e passa a guardar TODA etapa
   *     depois da Planning. Planejado é onde o PO aloca a semana; entrar ali sem
   *     sprint é exatamente o "planejado para quando?" que a regra existe para
   *     não deixar acontecer.
   *
   * CONTINUA SENDO MOVIMENTO, e não estado — também decisão dele. Quem já está
   * depois da Planning sem sprint segue andando: entregar, devolver à área,
   * concluir. O que trava é ATRAVESSAR a Planning sem sprint. Por isso o caso
   * "entregar nunca trava" continua valendo: entregar parte de `em_andamento`,
   * que já está do lado de cá.
   *
   * `TIPOS_LIVRES` fica, vazia, porque o Worker repete a lista e há invariante
   * conferindo as duas cópias: apagar daqui e esquecer lá abriria a porta só no
   * servidor. */
  var TIPOS_LIVRES = [];

  function tipoLivre(m) {
    return TIPOS_LIVRES.indexOf(txt((m || {}).tipo).toLowerCase()) >= 0;
  }

  /** AS ETAPAS DEPOIS DA PLANNING — o lado da fronteira que exige sprint.
   *  `atrasado` entra porque é uma etapa de trabalho em curso, e sair da
   *  Planning direto para ela seria o mesmo atalho por outro nome. */
  var ETAPAS_POS_PLANNING = ['planejado', 'em_andamento', 'analise_qa', 'validacao_area',
                             'validacao', 'release', 'teste_release', 'concluido', 'atrasado'];

  /** Onde o time de produto chega sem sprint (ver `travaDeAlocacao`).
   *  Planejado entrou em 24/11/2026: "às vezes vou precisar deixar algo sem
   *  sprint para o dev lançar as horas, pois atuou em task fora da sprint". */
  var ETAPAS_DE_ENTREGA = ['planejado', 'analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release', 'concluido'];

  function posPlanning(etapa) { return ETAPAS_POS_PLANNING.indexOf(txt(etapa)) >= 0; }

  /** Mantida pelo nome: era a única etapa guardada, e quem lê o código antigo
   *  procura por ela. A regra agora consulta `ETAPAS_POS_PLANNING`. */
  var ETAPA_TRAVADA = 'em_andamento';

  /** A TRAVA PEGOU ESTE MOVIMENTO?
   *
   *  Devolve `{ trava, motivo }`. `trava: false` é o caminho normal — a função
   *  é chamada em TODA gravação do painel do dev, e o caso comum é passar.     */
  /* O QUE CHEGOU À VALIDAÇÃO ANTES DO REGIME CONCLUI SEM SPRINT (03/11/2026).
   * "Demandas que foram para validação atrasadas, sprint já fechada, não posso
   *  fechar dentro da nova sprint. Sistema está me obrigando a fazer isso."
   * A sprint delas já fechou e não aceita entrada; pôr na S1-11 só para
   * concluir contaria na semana errada. Concluir exige sprint só para o que o
   * dev ENTREGOU a partir do início da S1-11 — o resto é passado. Sem data de
   * entrega também é passado: a entrega é carimbada desde antes do regime. */
  var CONCLUIR_EXIGE_SPRINT_DESDE = '2026-11-02';
  function entregueNoRegime(m) {
    var e = iso((m || {}).entregue_em) || iso((m || {}).validacao_area_em);
    return !!e && e >= CONCLUIR_EXIGE_SPRINT_DESDE;
  }

  function travaDeAlocacao(m, etapaAntes, etapaDepois, hoje, opts) {
    var dia = iso(hoje) || new Date().toISOString().slice(0, 10);
    if (dia < TRAVA_DESDE) return { trava: false };
    if (!posPlanning(etapaDepois)) return { trava: false };
    /* DUAS FRONTEIRAS, e as duas são movimento:
         ATRAVESSAR a Planning sem sprint (a regra de 29/10), e
         COMEÇAR sem sprint (a regra original, que continua valendo).
       Só a primeira deixaria passar quem já estava em Planejado sem sprint
       antes da regra — e começar sem sprint é justamente o que a trava nasceu
       para impedir. Quem já está em andamento não é reexaminado. */
    var cruza = !posPlanning(etapaAntes);
    var comeca = txt(etapaDepois) === ETAPA_TRAVADA && txt(etapaAntes) !== ETAPA_TRAVADA;
    /* A TERCEIRA FRONTEIRA (02/11/2026): CONCLUIR. "Sprint passa a ser
       obrigatória para fechar, e apenas eu posso colocar. Bloqueante." Quem
       chega em Concluído sem sprint fica fora de toda conta de sprint — é o que
       fez a S5-10 fechar com 1 entrega numa semana de 141. */
    /* CONCLUIR SEM SPRINT É DO TIME DE PRODUTO (24/11/2026): "retirar o
       bloqueio e permitir, porém só time de produto deverá conseguir concluir".
       Para a área de produto (`opts.produto`, o dono da sprint) o fechamento sem
       sprint passa, e a demanda leva `concluido_sem_sprint` como sinal (o dev
       tratou sem avisar o produto, ou faltou organização). Para os demais, a
       trava de 02/11 continua. */
    var conclui = txt(etapaDepois) === 'concluido' && txt(etapaAntes) !== 'concluido' &&
                  entregueNoRegime(m) && !(opts && opts.produto);
    if (!cruza && !comeca && !conclui) return { trava: false };
    /* SÓ O PRODUTO LEVA A PLANEJADO EM DIANTE (30/12/2026): "toda demanda que é
       aberta deve cair em backlog e apenas o produto alocar sprint e levar para
       visão deles (planejado em diante). essa regra é para todos". Vale com ou
       sem sprint, em qualquer tema. `opts.leva` diz que quem move é do produto
       sem dar as dispensas de sprint de `opts.produto` (admin.html e Gantt). O
       épico fica de fora: a etapa dele é a das subtasks. */
    if (cruza && !(opts && (opts.produto || opts.leva)) && !(m && m.epico === true)) {
      return { trava: true, soProduto: true,
               motivo: 'Só o time de produto tira a demanda do Backlog e leva para Planejado em diante, ' +
                       'com a sprint definida. Peça ao PM/PO.' };
    }
    /* O TIME DE PRODUTO LEVA SEM SPRINT ATÉ A VALIDAÇÃO E O FECHAMENTO
       (24/11/2026): "itens tratados no kanban sem sprint estão sendo
       movimentados para validação PM/PO". Para a área de produto, ir sem
       sprint para Planejado, Validação da área, Validação PM/PO ou Concluído
       passa — o trabalho já foi feito (ou está fora da sprint de propósito) e a
       falta de sprint fica como sinal. Em andamento continua exigindo sprint. */
    if (opts && opts.produto && ETAPAS_DE_ENTREGA.indexOf(txt(etapaDepois)) >= 0) return { trava: false };
    if (tipoLivre(m)) return { trava: false };
    if (livreDeSprint(m)) return { trava: false };   // AudaxAuto (04/12/2026)
    if (doPO(m)) return { trava: false };
    if (conclui && !cruza && !comeca) {
      return { trava: true,
               motivo: 'Para concluir, a demanda precisa estar numa sprint, e esta não está ' +
                       'em nenhuma. Só o PM/PO marca a sprint — marque (ou peça) antes de concluir.' };
    }
    return {
      trava: true,
      motivo: 'Depois da Planning a demanda precisa estar numa sprint, e esta não ' +
              'está em nenhuma. Quem escolhe a sprint é o PM/PO — escolha (ou peça) ' +
              'a sprint antes de mover.',
    };
  }

  /** A SPRINT ATUAL E AS `n` SEGUINTES, atravessando mês e ano.
   *
   *  "Dando sempre a atual + 5 à frente." É a lista do seletor do PM/PO. As que
   *  já passaram neste mês não entram: repassar para uma semana encerrada é
   *  registrar um compromisso que não existiu. Fechadas saem — quem chama passa
   *  `fechadas` (rótulos), porque o módulo não lê a base sozinho. */
  function proximasSprints(hoje, n, feriados, fechadas) {
    var dia = iso(hoje) || new Date().toISOString().slice(0, 10);
    var fora = fechadas || [];
    var ano = +dia.slice(0, 4), mes = +dia.slice(5, 7);
    var agora = rotuloDeData(dia, feriados);
    var lista = [], viuAgora = false;
    for (var k = 0; k < 4 && lista.length < (n || 0) + 1; k++) {
      sprintsDoMes(ano, mes, feriados).forEach(function (s) {
        if (s.rotulo === agora) viuAgora = true;
        if (!viuAgora || lista.length >= (n || 0) + 1) return;
        if (fora.indexOf(s.rotulo) >= 0) return;
        lista.push({ rotulo: s.rotulo, de: s.de, ate: s.ate, dias: s.dias,
                     agora: s.rotulo === agora });
      });
      if (mes === 12) { mes = 1; ano += 1; } else { mes += 1; }
    }
    return lista;
  }

  /** AS SPRINTS QUE JA PASSARAM, da mais recente para tras (23/11/2026): "quero
   *  poder colocar tasks em sprints passadas, mas so a area de produto". Ate
   *  `n`, olhando no maximo tres meses para tras, sem as fechadas — fechada nao
   *  recebe demanda (`repassar`) e o numero apresentado nao muda. */
  function sprintsAnteriores(hoje, n, feriados, fechadas) {
    var dia = iso(hoje) || new Date().toISOString().slice(0, 10);
    var fora = fechadas || [];
    var agora = rotuloDeData(dia, feriados);
    var ano = +dia.slice(0, 4), mes = +dia.slice(5, 7);
    var lista = [];
    for (var k = 0; k < 4 && lista.length < (n || 0); k++) {
      sprintsDoMes(ano, mes, feriados).slice().reverse().forEach(function (s) {
        if (lista.length >= (n || 0)) return;
        if (chaveOrdem(s.rotulo) >= chaveOrdem(agora) || fora.indexOf(s.rotulo) >= 0) return;
        lista.push({ rotulo: s.rotulo, de: s.de, ate: s.ate, dias: s.dias, passada: true });
      });
      if (mes === 1) { mes = 12; ano -= 1; } else { mes -= 1; }
    }
    return lista;
  }

  /** Quem pode repassar uma demanda para a sprint.
   *
   *  PELO PAPEL, e nunca pelo nome. É a mesma trava do Validado em Comitê, e ela
   *  existe porque há dois Guilhermes no time: autorizar por nome dá o poder a
   *  quem só tem o nome parecido. */
  function podeRepassar(papel) { return txt(papel) === 'admin'; }

  /* ═══ O FECHAMENTO DA SPRINT ══════════════════════════════════════════════
   *
   * Abrir uma sprint não é um ato: `S2-11` existe porque a semana existe. Encher
   * é que é o ato, e ele já tem dois gestos (o chip e o lote). FECHAR é o ato
   * que faltava, e ele tem consequência — por isso tem registro.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * O QUE FICA GUARDADO, E O QUE NÃO FICA.
   *
   * Guarda-se o ATO: quem fechou, quando, e o destino e o motivo de cada
   * demanda que não entregou.
   *
   * NÃO SE GUARDA O PLACAR. A tentação é carimbar "6 entregues, 89 pontos" e
   * acabou — e isso estaria errado por construção: pela regra retroativa de
   * novembro, uma demanda entregue na quinta e aprovada pelo PM/PO na terça
   * seguinte entra nos pontos DESTA sprint depois de ela fechada. O número
   * continua assentando, e um carimbo o congelaria numa foto que já nasce
   * desatualizada. O placar é DERIVADO, sempre (ver `capacidade.js`).
   *
   * REVISTO EM 14/12/2026: o número andou para TRÁS depois do fechamento (95%
   * → 92%, devoluções na segunda). Agora o fechamento grava a `foto` — a
   * situação de cada demanda, não um total solto — e a aprovação posterior
   * ainda passa aguardando para validada, sem mexer no percentual. Ver
   * `fotoDoFechamento`.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * FECHADA É FECHADA — decisão do Fernando: "não entra nem sai mais".
   *
   * `repassar` e `retirar` passam a recusar, e o Worker recusa junto. Não há
   * reabertura: o botão foi oferecido e recusado, e a ausência dele é o que faz
   * o número apresentado na sexta continuar o mesmo na segunda.
   *
   * O PREÇO ESTÁ DITO: fechar por engano não tem volta pela tela. Por isso o
   * fechamento é um diálogo com a lista inteira à vista, e não um botão solto.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * O MOTIVO É POR DEMANDA — também decisão dele.
   *
   * Um texto para a sprint inteira vira "semana curta" e não responde a
   * pergunta do comitê, que é sobre UMA demanda: "por que a AX-301 ficou para a
   * semana seguinte?". O motivo entra no `sprint_po_historico`, junto do pulo
   * que ele explica.                                                         */
  var MIN_MOTIVO_CARRY = 8;

  /* ═══ O CICLO DA SPRINT: MONTANDO → EM CURSO → FECHADA ════════════════════
   *
   * "Em adm a etapa Planejado servirá para eu alocar as demandas selecionando a
   *  sprint que ela fará parte. QUANDO EU INICIAR A SPRINT as demandas ficarão
   *  disponíveis para o time."
   *
   * EU TINHA DITO QUE ABRIR NÃO ERA ATO, e estava errado. A sprint existe no
   * calendário, sim — mas ENCHER e DISPONIBILIZAR são dois momentos, e separá-
   * los é o que permite montar a semana com calma sem o time ver a montagem
   * mudando de forma debaixo dele. O PO aloca em Planejado, confere, e só então
   * inicia.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * UM REGISTRO POR SPRINT, com os dois carimbos — e isto PRECISOU de cuidado.
   *
   * `dados.sprints` já existia e guardava só fechamentos; `estaFechada` era
   * "existe entrada para esta sprint". Acrescentar uma entrada no INÍCIO faria
   * toda sprint iniciada ser lida como FECHADA, e a trava do fechamento
   * barraria a semana inteira no dia em que ela começasse.
   *
   * Então a pergunta deixou de ser "existe entrada?" e passou a ser "a entrada
   * tem o carimbo de fechamento (`em`)?". O Worker foi corrigido junto, e há
   * invariante medindo os dois lados.
   *
   * MONTANDO é o estado SEM registro nenhum, e é onde está toda a base hoje —
   * nenhuma migração, e nada aparece para o time antes de alguém decidir.   */

  /** O registro da sprint: `{ rotulo, iniciada_em, iniciada_por, em, por, carry }`.
   *  `null` enquanto ninguém iniciou nem fechou. */
  function registros(dados) {
    var f = (dados || {}).sprints;
    return Array.isArray(f) ? f.filter(Boolean) : [];
  }

  function registroDe(dados, rotulo) {
    var s = txt(rotulo);
    var achou = null;
    registros(dados).forEach(function (f) { if (txt(f.rotulo) === s) achou = f; });
    return achou;
  }

  /* `fechamentos`/`fechamentoDe` continuam, com o sentido ESTRITO: só o que
     tem carimbo de fechamento. Quem perguntava por eles queria isso. */
  function fechamentos(dados) {
    return registros(dados).filter(function (f) { return !!iso(f.em); });
  }

  function fechamentoDe(dados, rotulo) {
    var r = registroDe(dados, rotulo);
    return (r && iso(r.em)) ? r : null;
  }

  function estaFechada(dados, rotulo) { return !!fechamentoDe(dados, rotulo); }

  /** { rotulo: dia do fechamento } das sprints fechadas — o que a regra da
   *  entrega (`sprintDaIdaValidacao`) precisa para saber se a sprint da flag
   *  ainda estava aberta quando a demanda foi para validacao. */
  function fechamentoEm(dados) {
    var o = {}, fotos = {}, dets = {};
    fechamentos(dados).forEach(function (f) {
      if (!txt(f.rotulo)) return;
      o[txt(f.rotulo)] = iso(f.em);
      if (f.foto && typeof f.foto === 'object' && f.foto.itens && typeof f.foto.itens === 'object') {
        fotos[txt(f.rotulo)] = f.foto.itens;
        if (f.foto.det && typeof f.foto.det === 'object') dets[txt(f.rotulo)] = f.foto.det;
      }
    });
    /* A FOTO DO FECHAMENTO viaja junto, sem aparecer nas chaves: quem percorre
       `fech` como { rotulo: dia } continua vendo so isso. Ver `fotoDoFechamento`. */
    Object.defineProperty(o, '_fotos', { value: fotos, enumerable: false });
    Object.defineProperty(o, '_dets', { value: dets, enumerable: false });
    return o;
  }

  /* ═══ FECHADA É FECHADA, TAMBÉM NO NÚMERO (14/12/2026) ═════════════════════
   *
   * "Fechei a sprint final de semana, estava 95% e agora está 92%. Isso não pode
   *  acontecer." A S2-12 fechou com 202 de 213 (95%). Na segunda, a área devolveu
   * quatro demandas que estavam em validação (AX-894, AX-1886, AX-1889,
   * AX-2240), o PM/PO devolveu a AX-887 e a AX-895, negada no fechamento, foi
   * reativada ainda marcada na S2-12: 197 de 214 (92%). O placar era derivado do
   * estado de HOJE, e o "não se guarda o placar" lá em cima deixava o número
   * andar para trás.
   *
   * A FOTO: ao fechar, grava-se no registro da sprint a situação de cada demanda
   * da conta — `itens: { id: 'v'|'a'|'p'|'c'|'s'|'r' }` (validada, aguardando
   * aprovação, pausada, em curso, transbordou, replanejada). Na sprint fechada
   * COM foto, a situação vem dela:
   *   - quem não está na foto não entra na conta (reativada, entrada tardia);
   *   - entregue no fechamento continua entregue, mesmo devolvida depois — a
   *     devolução conta como atraso na sprint seguinte, onde ela já é contada;
   *   - aguardando que o PM/PO aprova depois vira validada (o percentual não
   *     muda: os dois são entrega), salvo `fechado_fora_do_prazo`;
   *   - não entregue no fechamento continua não entregue.
   * Total e entregues ficam iguais aos do dia do fechamento, por construção.
   * Sprint fechada SEM foto (as anteriores a esta regra) segue a conta antiga. */
  function fotoDe(fech, rotulo) {
    var f = fech && fech._fotos;
    return (f && f[txt(rotulo)]) || null;
  }

  /** A demanda está na foto do fechamento desta sprint? (a tela usa para não
   *  tirar da conta a que foi negada DEPOIS do fechamento) */
  function congeladaNoFechamento(m, rotulo, fech) {
    var f = fotoDe(fech, rotulo);
    return !!(f && m && f[m.id]);
  }

  /* ═══ O ACOMPANHAMENTO DA SPRINT FECHADA SEGUE A FOTO (15/12/2026) ═════════
   *
   * "No axis, sprint S2-12 hoje está com 94%, ontem havíamos travado em 95%."
   * O placar estava certo (202/213); a aba Entregas da sprint (axis e admin)
   * fazia a conta dela: só as demandas ainda marcadas na sprint. As 11 que o
   * carry levou para a S3-12 sumiram da conta e a aba mostrava 202/202, 100%.
   *
   * Na sprint fechada COM foto, as duas telas listam e classificam por aqui —
   * as mesmas demandas e a mesma situação do placar, então o total e os
   * entregues são os do fechamento:
   *   'v'/'a' → entregue ou aguardando (`situacaoNaSprint`);
   *   'p'     → pausada (= entregue, como no placar);
   *   'c'/'s' → aberta (não entregue no fechamento; transbordou inclusive);
   *   'r'     → fora (replanejada sai do total, como no placar).
   * Negada depois do fechamento continua na conta. Sem foto: null, e a tela
   * segue a conta dela. */
  function situacaoNoAcompanhamento(m, rotulo, etapa, feriados, fech) {
    var r = txt(rotulo), foto = fotoDe(fech, r);
    if (!foto || !m) return null;
    var k = foto[m.id];
    if (!k || k === 'r') return null;
    if (k === 'p') return 'pausada';
    if (k === 'c' || k === 's') return 'aberta';
    return situacaoNaSprint(m, r, txt(etapa), feriados, fech);
  }

  /** As demandas da sprint fechada com foto, como no placar (inclusive a
   *  apagada, oculta ou mesclada depois, com dev e trilha da foto); `null` sem
   *  foto. */
  function demandasDoAcompanhamento(dados, rotulo, etapaDe, fech) {
    var f = fech || fechamentoEm(dados);
    if (!fotoDe(f, rotulo)) return null;
    return demandasDaSprintPorEntrega(dados, rotulo, '', etapaDe, f).filter(function (m) {
      return !!situacaoNoAcompanhamento(m, rotulo, etapaDe ? etapaDe(m) : txt(m.status_planejamento), (dados || {}).feriados || [], f);
    });
  }

  var FOTO_DA_SITUACAO = { entregue: 'v', aguardando: 'a', pausada: 'p', em_curso: 'c' };

  /** A FOTO desta sprint, pelo placar de agora: `{ em, total, entregues, pct,
   *  pontosTotal, pontosEntregues, itens }`. Chamada no fechamento, depois do
   *  carry-over (o transbordou precisa estar na lista `carry`). */
  /* A PAUSADA CONTINUA ENTREGUE NO FECHAMENTO (28/12/2026): "a sprint anterior
     estava com 90% e agora 88%". A pausada conta como entregue (08/11), mas o
     carry-over a leva para a seguinte antes da foto, e ela saia como
     transbordada: a S4-12 foi de 140 para 138 de 156 ao fechar (AX-1060 e
     AX-2599). `pausadas` = { id: true } de antes do carry-over. */
  function fotoDoFechamento(dados, rotulo, etapaDe, pausadas) {
    var r = txt(rotulo);
    if (!sprintNoRegimeDeEntrega(r, (dados || {}).feriados)) return null;
    var p = placarDaSprint(dados, r, etapaDe, '', { semFoto: true, tudo: true });
    var itens = {};
    var marca = function (lista, k) { (lista || []).forEach(function (m) { if (m && m.id) itens[m.id] = k; }); };
    marca(p.itens.validados, 'v'); marca(p.itens.aguardando, 'a'); marca(p.itens.pausadas, 'p');
    marca(p.itens.emCurso, 'c'); marca(p.itens.saiu, 's'); marca(p.itens.replanejadas, 'r');
    p.itens.saiu.forEach(function (m) {
      if (!pausadas || !pausadas[m.id]) return;
      itens[m.id] = 'p'; p.entregues += 1; p.pontosEntregues += pontosDe(m);
    });
    p.pct = p.total ? Math.round(p.entregues / p.total * 100) : 0;
    /* O DETALHE DE CADA UMA, no dia (14/12/2026): código, pontos, dev e trilha.
       Sem ele, repontuar, trocar o dev, mudar a trilha ou APAGAR a demanda
       depois do fechamento mexia nos pontos, no ranking, na conta por time e no
       total da sprint fechada (a S2-11 e a S4-11 perderam uma demanda apagada). */
    var det = {};
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || !m.id || !itens[m.id]) return;
      det[m.id] = [txt(m.codigo), pontosDe(m), txt(m.dev), trilhaDe(m)];
      if (duasFaixas(r)) det[m.id].push(faixaDaDemanda(dados, m, r));
    });
    return { total: p.total, entregues: p.entregues, pct: p.pct,
             pontosTotal: p.pontosTotal, pontosEntregues: p.pontosEntregues, itens: itens, det: det };
  }

  /** A demanda como estava no fechamento, para a conta da sprint fechada:
   *  pontos, dev e trilha da foto; o resto (etapa, título) é o de hoje. A que
   *  foi APAGADA volta como um registro mínimo, para não sumir do total. */
  function comoNaFoto(m, id, det, rotulo) {
    var d = det && det[id];
    var o = Object.assign({}, m || { id: id, codigo: d ? d[0] : id, titulo: '(apagada depois do fechamento)', apagada: true });
    if (d) {
      o.poker_pontos = d[1]; o.dev = d[2];
      o.dados_bi = d[3] === 'dados_bi';
      if (d[4]) o.sprint_faixa = txt(rotulo) + ':' + d[4];
    }
    return o;
  }

  /* ═══ "S2-12 FORA DO PRAZO" — A SPRINT FLUTUANTE (14/12/2026) ═══════════════
   *
   * "Caso alguma demanda volte e precise ser encerrada novamente já com sprint
   *  fechada, crie a mesma sprint de forma flutuante, S2-12 fora do prazo."
   *
   * O Worker carimba `reaberta_fora_do_prazo: { sprint, em, por, de, vezes }` na
   * demanda ENTREGUE na foto de uma sprint fechada que volta para uma etapa
   * aberta (`marcaReabertaForaDoPrazo`) e a leva para o QUADRO da sprint
   * corrente. Ela:
   *   - continua entregue na sprint fechada (a foto);
   *   - não entra na conta de sprint nenhuma (`contaNaSprint`, `situacaoNaSprint`);
   *   - conta na flutuante `placarForaDoPrazo`: reabertas x reentregues.
   * Entram na flutuante também as que ENTRARAM na sprint depois do fechamento
   * (`lancado_fora_do_prazo`, `fechado_fora_do_prazo`) e não estão na foto. */
  function reabertaDe(m) {
    var f = (m || {}).reaberta_fora_do_prazo;
    return (f && typeof f === 'object' && rotuloValido(txt(f.sprint))) ? f : null;
  }
  function reabertaDeOutra(m, rotulo) {
    var f = reabertaDe(m), r = txt(rotulo);
    /* Da S5-12 em diante vale a ULTIMA ida (`idaQueConta`): a reaberta conta na
       sprint em que esta, como aberta, e e entregue nela quando voltar. */
    if (r && chaveOrdem(r) >= chaveOrdem(ULTIMA_IDA_SPRINT)) return false;
    return !!f && txt(f.sprint) !== r;
  }
  var ULTIMA_IDA_SPRINT = 'S5-12-2026';
  /** Reaberta que ja conta numa sprint pela ultima ida: fora da flutuante. */
  function contaPelaUltimaIda(m) {
    if (idaQueConta(m) >= REGRA_ULTIMA_IDA_DESDE) return true;
    var s = doPO(m);
    return !!s && ETAPAS_REENTREGUE.indexOf(txt((m || {}).status_planejamento)) < 0 && chaveOrdem(s) >= chaveOrdem(ULTIMA_IDA_SPRINT);
  }
  var ETAPAS_REENTREGUE = ['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release', 'concluido'];
  function placarForaDoPrazo(dados, rotulo, etapaDe, trilha) {
    var r = txt(rotulo), fech = fechamentoEm(dados), foto = fotoDe(fech, r);
    var q = { rotulo: r, nome: rotuloCurto(r) + ' fora do prazo', total: 0, reentregues: 0, pendentes: 0, concluidas: 0,
              itens: { reabertas: [], entradas: [], reentregues: [], pendentes: [] } };
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || m.mesclado_em || !daTrilha(m, trilha)) return;
      var ra = reabertaDe(m);
      var reab = !!ra && txt(ra.sprint) === r && !contaPelaUltimaIda(m);
      var lf = m.lancado_fora_do_prazo, ff = m.fechado_fora_do_prazo;
      var entrou = !reab && !!foto && !foto[m.id] &&
        ((lf && typeof lf === 'object' && txt(lf.sprint) === r) || (ff && typeof ff === 'object' && txt(ff.sprint) === r));
      if (!reab && !entrou) return;
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (e === 'negada') return;
      q.total += 1;
      (reab ? q.itens.reabertas : q.itens.entradas).push(m);
      if (ETAPAS_REENTREGUE.indexOf(e) >= 0) { q.reentregues += 1; q.itens.reentregues.push(m); if (validadaPeloPO(e)) q.concluidas += 1; }
      else { q.pendentes += 1; q.itens.pendentes.push(m); }
    });
    q.pct = q.total ? Math.round(q.reentregues / q.total * 100) : null;
    return q;
  }

  /** A SPRINT JÁ FOI INICIADA? É isto que libera as demandas para o time.
   *  Fechada conta como iniciada: ela correu e acabou. */
  function estaIniciada(dados, rotulo) {
    var r = registroDe(dados, rotulo);
    return !!(r && (iso(r.iniciada_em) || iso(r.em)));
  }

  /** `montando` | `em_curso` | `fechada`. */
  function situacaoDaSprint(dados, rotulo) {
    if (estaFechada(dados, rotulo)) return 'fechada';
    if (estaIniciada(dados, rotulo)) return 'em_curso';
    return 'montando';
  }

  /* ═══ AS VENCIDAS ENTRAM COMO PRIORITÁRIAS ═════════════════════════════════
   *
   * "Ao dar início, itens já alocados vencidos entrarão no backlog da sprint
   *  como prioritários."
   *
   * QUEM ENTRA: tem dev, já passou da Planning, ainda não foi entregue (nem
   * validação, nem concluída) e o prazo venceu — a mesma regra de atraso das
   * telas (`PRAZO.estaAtrasada`), injetada para não existir uma segunda.
   * Demanda que já está numa sprint POSTERIOR a esta fica onde está: alguém a
   * empurrou para a frente de propósito.
   *
   * ENTRAR É `repassar`, nunca escrever o campo: é ele que grava a linha do
   * histórico (o denominador do placar), conta o pulo ("entrou atrasada") e
   * recusa sprint fechada — o mesmo motivo de `fechar` usá-lo no carry-over.
   *
   * PRIORITÁRIA É A PRIORIDADE ALTA, e não uma posição nova no quadro. A ordem
   * das três telas é por prioridade (`ordem-kanban.js`) e o atraso é destaque,
   * não posição; subir a prioridade no ato de iniciar respeita as duas regras.
   * A prioridade de antes fica guardada em `sprint_prioritaria`, com a sprint,
   * para o card dizer por que subiu.                                         */
  var ETAPAS_VENCIVEIS = ['planejado', 'em_andamento', 'atrasado'];

  function vencidasParaPriorizar(dados, rotulo, hoje, opts) {
    var r = txt(rotulo);
    var o = opts || {};
    // Só a regra que o chamador passou: puxar com uma regra adivinhada mexe
    // na prioridade de quem não devia.
    var P = o.prazo;
    var etapaDe = o.etapaDe;
    var dia = iso(hoje) || new Date().toISOString().slice(0, 10);
    if (!P || typeof P.estaAtrasada !== 'function') return [];
    return ((dados || {}).melhorias || []).filter(function (m) {
      if (!m || m.oculto || m.mesclado_em || !txt(m.dev) || !contaNaSprint(m, r)) return false;
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (ETAPAS_VENCIVEIS.indexOf(e) < 0) return false;
      if (!P.estaAtrasada(m, e, dia)) return false;
      // Só quem JÁ ESTAVA numa sprint: a do backlog não foi alocada pelo PM/PO.
      var s = doPO(m);
      return !!s && (s === r || chaveOrdem(s) < chaveOrdem(r));
    });
  }

  /* ═══ AS PAUSADAS TRANSBORDAM ══════════════════════════════════════════════
   *
   * "Na virada tudo que estiver pausado deverá ser transbordado para nova
   *  sprint também (principalmente nessa primeira virada)."
   *
   * QUEM ENTRA: pausada (`pausado_em`) que ainda não foi entregue — nem
   * validação, nem concluída, nem negada —, em qualquer etapa, com ou sem dev.
   * Não muda a prioridade (isso é das vencidas) nem tira a pausa: ela entra na
   * sprint para não sumir do compromisso da semana enquanto espera o terceiro.
   * Mesma regra das vencidas para sprint POSTERIOR: fica onde está.
   *
   * SÓ TRANSBORDA O QUE JÁ ESTAVA NUMA SPRINT (08/12/2026). "Só pode entrar
   * quando o time de produto aloca." A pausada sem sprint está no backlog —
   * ou nunca foi alocada, ou o PM/PO a TIROU da sprint de propósito — e puxá-la
   * na virada desfazia essa decisão: AX-019, AX-469, AX-748, AX-879 e AX-1114
   * foram tiradas da S1-12 em 04/12 e voltaram sozinhas no início da S2-12.
   * A mesma porta valia para as vencidas (AX-701 e AX-736 entraram assim na
   * S1-12), e fechou junto.                                                 */
  var ETAPAS_ENTREGUES = ['concluido', 'negada', 'analise_qa', 'validacao', 'validacao_area', 'release', 'teste_release'];

  function pausadasParaTransbordar(dados, rotulo, opts) {
    var r = txt(rotulo);
    var etapaDe = (opts || {}).etapaDe;
    return ((dados || {}).melhorias || []).filter(function (m) {
      if (!m || m.oculto || m.mesclado_em || !txt(m.pausado_em) || !contaNaSprint(m, r)) return false;
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (ETAPAS_ENTREGUES.indexOf(e) >= 0) return false;
      // Só quem JÁ ESTAVA numa sprint anterior. Pausada no backlog (nunca
      // alocada, ou tirada da sprint pelo PM/PO) fica no backlog.
      var s = doPO(m);
      return !!s && s !== r && chaveOrdem(s) < chaveOrdem(r);
    });
  }

  function ehPrioritariaDaSprint(m, rotulo) {
    var p = (m || {}).sprint_prioritaria;
    return !!(p && txt(p.sprint) && (!rotulo || txt(p.sprint) === txt(rotulo)));
  }

  /** O PM/PO INICIA a sprint: daqui em diante o time a enxerga.
   *
   *  `opts`: `{ prazo, etapaDe }` para puxar as vencidas (ver acima). Sem
   *  `prazo` disponível nada é puxado — melhor não puxar do que puxar errado.
   *  O retorno ganha `prioritarias` (códigos); `demandas` e `semDev` passam a
   *  contar a sprint JÁ com as puxadas, que é o que o time vai ver. */
  function iniciar(dados, rotulo, quem, hoje, opts) {
    var r = txt(rotulo);
    if (!rotuloValido(r)) return { ok: false, erro: 'Sprint inválida.' };
    if (estaFechada(dados, r)) {
      return { ok: false, erro: 'A sprint ' + rotuloCurto(r) + ' já foi fechada.' };
    }
    if (estaIniciada(dados, r)) {
      return { ok: false, erro: 'A sprint ' + rotuloCurto(r) + ' já está em curso.' };
    }
    var dia = iso(hoje);
    var puxadas = [];
    vencidasParaPriorizar(dados, r, hoje, opts).forEach(function (m) {
      if (doPO(m) !== r) {
        var rp = repassar(m, r, quem, hoje, { dados: dados });
        if (!rp.ok) return;              // em sprint fechada: fica onde está
      }
      m.sprint_prioritaria = { sprint: r, em: dia, por: txt(quem),
                               prioridade_antes: txt(m.prioridade) };
      m.prioridade = 'alta';
      puxadas.push(m.codigo || m.id);
    });
    // As pausadas depois das vencidas: uma que já entrou acima não repete.
    var transbordadas = [];
    pausadasParaTransbordar(dados, r, opts).forEach(function (m) {
      if (doPO(m) === r) return;
      var rp = repassar(m, r, quem, hoje, { dados: dados });
      if (rp.ok) transbordadas.push(m.codigo || m.id);
    });
    if (!Array.isArray(dados.sprints)) dados.sprints = [];
    var reg = registroDe(dados, r);
    if (!reg) { reg = { rotulo: r }; dados.sprints.push(reg); }
    reg.iniciada_em = dia;
    reg.iniciada_por = txt(quem);
    if (puxadas.length) reg.prioritarias = puxadas.slice();
    if (transbordadas.length) reg.pausadas = transbordadas.slice();
    /* A LISTA DO PREVISTO (28/12/2026): o que está na sprint ao iniciar, com as
       puxadas acima. Gravada uma vez; o Worker não deixa trocar. */
    if (chaveOrdem(r) >= chaveOrdem(PREVISTO_SPRINT)) {
      var pa = placarDaSprint(dados, r, (opts || {}).etapaDe, '', { tudo: true }), ab = {};
      ['validados', 'aguardando', 'pausadas', 'emCurso', 'saiu'].forEach(function (k) {
        (pa.itens[k] || []).forEach(function (m) { if (m && m.id) ab[m.id] = 1; });
      });
      reg.abertura = { em: dia, itens: ab };
      if (duasFaixas(r)) {
        // A faixa de cada uma no início: mudar o tipo do card depois não mexe na conta.
        var fx = {};
        ((dados || {}).melhorias || []).forEach(function (m) { if (m && ab[m.id]) fx[m.id] = faixaDaDemanda({}, m, r); });
        reg.abertura.faixas = fx;
        reg.abertura.reserva = { pct: reservaValida((opts || {}).reserva), capacidade: (opts || {}).capacidade || {} };
      }
    }
    var dem = demandasDaSprint(dados, r);
    return { ok: true, demandas: dem.length,
             semDev: dem.filter(function (m) { return !txt(m.dev); }).length,
             prioritarias: puxadas, pausadas: transbordadas };
  }

  /** Os rótulos fechados, para quem só precisa da lista. */
  function rotulosFechados(dados) {
    return fechamentos(dados).map(function (f) { return txt(f.rotulo); }).filter(Boolean);
  }

  /* ═══ O QUE O TIME VÊ ══════════════════════════════════════════════════════
   *
   * "Quando eu iniciar a sprint as demandas ficarão disponíveis para o time, o
   *  que não estiver com nome alocado ficará disponível no backlog dos devs."
   *
   * DUAS REGRAS, e elas respondem perguntas diferentes:
   *
   * `escondidaDoTime`  a demanda está numa sprint que o PO ainda MONTA. Ela
   *                    some do painel do dev até a sprint começar — é o ponto
   *                    inteiro de separar montar de iniciar.
   *
   * `naPoolDoTime`     a demanda está numa sprint EM CURSO e sem dono. Ela
   *                    aparece para TODO MUNDO, e não só para quem tem o nome
   *                    nela: é trabalho combinado que ainda não foi pego.
   *
   * FORA DE SPRINT NUNCA SE ESCONDE. Sustentação começa sem sprint (ver
   * `travaDeAlocacao`), e o backlog do dev é o lugar dela — esconder o que não
   * está em sprint nenhuma apagaria metade do painel.                       */
  function escondidaDoTime(dados, m) {
    var s = doPO(m);
    if (!s) return false;
    if (naVitrine(m)) return false;
    /* COM DEV, NUNCA SE ESCONDE (30/10/2026). "AX-1151 não está visível para
       Marina. Sprint eu preciso enxergar as atuais e as que vão entrar na
       S1-11, não mude o comportamento." A demanda dela estava em Planejado na
       S1-11, ainda montando, com prazo para hoje — e sumiu do painel de quem
       tinha de entregá-la. Esconder a MONTAGEM vale para o que não tem dono;
       o trabalho já alocado a alguém aparece para essa pessoa, com o chip da
       sprint dizendo para qual semana vai. Iniciar continua sendo o que leva
       o sem-dono ao backlog do time (`naPoolDoTime`).
       16/11/2026: DEIXOU DE SER TRANSIÇÃO. Era "até fechar a S1-11"; fechada
       ela, as tarefas da S3-11 (montando na segunda de manhã) e as mandadas para
       uma sprint futura sumiram do Meu trabalho de quem tinha de fazê-las —
       "algumas tarefas não estão aparecendo para os usuários". Decisão: o que
       tem dev aparece SEMPRE para essa pessoa, com o chip da sprint. Esconder a
       montagem continua valendo só para o SEM DONO. */
    if (txt((m || {}).dev)) return false;
    return situacaoDaSprint(dados, s) === 'montando';
  }

  /* ═══ A VITRINE: O BACKLOG DA SPRINT À VISTA ═══════════════════════════════
   *
   * "Necessito visualizar backlog da sprint para eu poder direcionar. Poderá
   *  ser visível p/ time, quando em backlog, porém marcado a sprint."
   *
   * A demanda que tem sprint marcada e AINDA ESTÁ ANTES DE PLANEJADO (backlog,
   * levantar requisito, planning) aparece para o time inteiro, com o chip da
   * sprint — mesmo com a sprint em montagem. É vitrine, não compromisso: o que
   * o PO alocou em Planejado continua escondido até ele iniciar, que é o ponto
   * de separar montar de iniciar.                                           */
  var ETAPAS_VITRINE = ['backlog', 'levantar_req', 'planning'];

  function naVitrine(m, etapa) {
    if (!doPO(m)) return false;
    var e = txt(etapa != null ? etapa : (m || {}).status_planejamento);
    return ETAPAS_VITRINE.indexOf(e) >= 0;
  }

  /** PLANEJADO NA SPRINT NÃO EXIGE DEV.
   *
   *  "Nesse último caso, o dev não pode ser obrigatório." A demanda em
   *  Planejado com sprint marcada é trabalho combinado para a semana que
   *  ainda não tem dono — vai para o backlog do time quando a sprint começar
   *  (`naPoolDoTime`). Exigir o dev aqui obrigaria o PO a inventar um dono.
   *  De Em andamento em diante o dev continua obrigatório: ali alguém já pegou. */
  function dispensaDev(etapa, sprint) {
    return txt(etapa) === 'planejado' && rotuloValido(sprint);
  }

  /* ═══ A CAPACIDADE DA SPRINT, POR FRENTE ═══════════════════════════════════
   *
   * "Faça um cálculo para cada divisão de times (cada dev recebe 30 pontos),
   *  multiplique pela quantidade de pessoas para ter noção da capacidade da
   *  sprint. Isso irá sugerir alocar demandas para a próxima sprint."
   *
   * A DIVISÃO É A FRENTE (`pipelines.js`): é o cadastro que diz de que time
   * cada pessoa é, e a demanda herda a frente de quem a faz — ou da marca
   * Dados/BI. Tudo entra injetado (`frenteDoDev`, `frenteDe`), para não
   * existir uma segunda definição de "de que time é".
   *
   * O ALOCADO é a soma dos pontos do poker das demandas que estão NESTA sprint
   * (`sprint_po`), com o ponto de dupla repartido entre as frentes das duas
   * pessoas — a mesma regra do ranking. Negada não ocupa capacidade.
   *
   * A SUGESTÃO só olha o que ainda não começou (backlog até planejado) e tira
   * do FIM da ordem do quadro (`compara`, de `ordem-kanban.js`): prioridade
   * mais baixa e prazo mais longe saem primeiro, até caber.                 */
  var PONTOS_POR_DEV = 30;
  var ETAPAS_MOVIVEIS = ['backlog', 'levantar_req', 'planning', 'planejado'];

  function capacidadeDaSprint(dados, rotulo, o) {
    var r = txt(rotulo);
    var opt = o || {};
    var porDev = Number(opt.pontosPorDev) > 0 ? Number(opt.pontosPorDev) : PONTOS_POR_DEV;
    var etapaDe = opt.etapaDe;
    var fDev = opt.frenteDoDev || function () { return ''; };
    var fDem = opt.frenteDe || function () { return ''; };
    var SEM = opt.semFrente || 'Desenvolvimento';
    var eq = {};
    var pega = function (f) {
      var k = f || SEM;
      if (!eq[k]) eq[k] = { frente: k, pessoas: [], capacidade: 0, alocado: 0, itens: [] };
      return eq[k];
    };
    (opt.devs || []).forEach(function (nome) {
      var e = pega(fDev(nome));
      if (e.pessoas.indexOf(nome) < 0) { e.pessoas.push(nome); e.capacidade += porDev; }
    });
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || m.oculto || m.mesclado_em || !naSprint(m, r) || !contaNaSprint(m, r)) return;
      var et = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (et === 'negada') return;
      var pts = pontosDe(m);
      var nomes = txt(m.dev).split('/').map(function (x) { return x.trim(); }).filter(Boolean);
      var partes = nomes.length
        ? nomes.map(function (n) { return fDev(n) || fDem(m); })
        : [fDem(m)];
      partes.forEach(function (f) {
        var e = pega(f);
        e.alocado += pts / partes.length;
        if (e.itens.indexOf(m) < 0) e.itens.push(m);
      });
    });
    var ordem = opt.compara || function (a, b) { return pontosDe(a) - pontosDe(b); };
    return Object.keys(eq).map(function (k) {
      var e = eq[k];
      e.alocado = Math.round(e.alocado * 10) / 10;
      e.saldo = Math.round((e.capacidade - e.alocado) * 10) / 10;
      e.pct = e.capacidade ? Math.round(e.alocado / e.capacidade * 100) : null;
      e.semPontos = e.itens.filter(function (m) { return !pontosDe(m); }).length;
      e.sugeridas = [];
      if (e.capacidade && e.alocado > e.capacidade) {
        var falta = e.alocado - e.capacidade;
        var moviveis = e.itens.filter(function (m) {
          var et = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
          return ETAPAS_MOVIVEIS.indexOf(et) >= 0 && pontosDe(m) > 0 &&
                 !ehPrioritariaDaSprint(m, r);
        }).slice().sort(ordem).reverse();
        for (var i = 0; i < moviveis.length && falta > 0; i++) {
          e.sugeridas.push(moviveis[i]);
          falta -= pontosDe(moviveis[i]);
        }
      }
      return e;
    }).sort(function (a, b) {
      if ((a.frente === SEM) !== (b.frente === SEM)) return a.frente === SEM ? -1 : 1;   // a frente geral primeiro
      return a.frente.localeCompare(b.frente, 'pt-BR');
    });
  }

  /* ═══ A CAPACIDADE POR TRILHA, COM DESENVOLVIMENTO ABERTO POR FRENTE ════════
   *
   * "Preciso ter por Desenvolvimento (engloba geral), Dados/BI e Sales apenas.
   *  Em Desenvolvimento eu terei a quebra (Automação e RPA, IA...)."
   *
   * DOIS GRUPOS, OS MESMOS DA CONTA DA SPRINT (`TRILHAS`): a demanda cai pelo
   * que ela É (`trilhaDe`: marca Dados/BI ou, sem ela, Desenvolvimento); a
   * pessoa cai pela frente do cadastro (`frenteDoDev`) — a de Dados no grupo
   * Dados/BI, todas as outras no Desenvolvimento. Dentro de Desenvolvimento, as linhas são as frentes de
   * quem faz (a demanda sem dev entra em "sem frente").
   *
   * A SUGESTÃO É DO GRUPO, e não da frente: é o grupo que tem capacidade
   * combinada, e mover entre frentes do mesmo grupo não libera nada.         */
  function capacidadePorTrilha(dados, rotulo, o) {
    var r = txt(rotulo);
    var opt = o || {};
    var porDev = Number(opt.pontosPorDev) > 0 ? Number(opt.pontosPorDev) : PONTOS_POR_DEV;
    var etapaDe = opt.etapaDe;
    var fDev = opt.frenteDoDev || function () { return ''; };
    var DADOS = txt(opt.frenteDados);
    var SEM = opt.semFrente || 'Desenvolvimento';
    var grupoDaPessoa = function (n) {
      var f = fDev(n);
      return f && f === DADOS ? 'dados_bi' : 'tecnologia';
    };
    var grupos = {};
    TRILHAS.forEach(function (t) {
      grupos[t.k] = { k: t.k, nome: t.k === 'tecnologia' ? 'Desenvolvimento' : t.nome, icone: t.icone,
                      pessoas: [], capacidade: 0, alocado: 0, itens: [], frentes: {} };
    });
    var frente = function (g, nome) {
      var k = nome || SEM;
      if (!g.frentes[k]) g.frentes[k] = { frente: k, pessoas: [], capacidade: 0, alocado: 0, itens: [] };
      return g.frentes[k];
    };
    (opt.devs || []).forEach(function (n) {
      var g = grupos[grupoDaPessoa(n)];
      if (g.pessoas.indexOf(n) >= 0) return;
      g.pessoas.push(n); g.capacidade += porDev;
      if (g.k === 'tecnologia') { var f = frente(g, fDev(n)); f.pessoas.push(n); f.capacidade += porDev; }
    });
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || m.oculto || m.mesclado_em || !naSprint(m, r) || !contaNaSprint(m, r)) return;
      var et = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (et === 'negada') return;
      var g = grupos[trilhaDe(m)];
      var pts = pontosDe(m);
      g.alocado += pts; g.itens.push(m);
      if (g.k !== 'tecnologia') return;
      var nomes = txt(m.dev).split('/').map(function (x) { return x.trim(); }).filter(Boolean);
      var fs = nomes.length ? nomes.map(function (n) { return fDev(n); }) : [''];
      fs.forEach(function (fn) {
        var f = frente(g, fn);
        f.alocado += pts / fs.length;
        if (f.itens.indexOf(m) < 0) f.itens.push(m);
      });
    });
    var ordem = opt.compara || function (a, b) { return pontosDe(a) - pontosDe(b); };
    var fecha = function (e) {
      e.alocado = Math.round(e.alocado * 10) / 10;
      e.saldo = Math.round((e.capacidade - e.alocado) * 10) / 10;
      e.pct = e.capacidade ? Math.round(e.alocado / e.capacidade * 100) : null;
      e.semPontos = e.itens.filter(function (m) { return !pontosDe(m); }).length;
      return e;
    };
    return TRILHAS.map(function (t) {
      var g = fecha(grupos[t.k]);
      g.sugeridas = [];
      if (g.capacidade && g.alocado > g.capacidade) {
        var falta = g.alocado - g.capacidade;
        var moviveis = g.itens.filter(function (m) {
          var et = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
          return ETAPAS_MOVIVEIS.indexOf(et) >= 0 && pontosDe(m) > 0 && !ehPrioritariaDaSprint(m, r);
        }).slice().sort(ordem).reverse();
        for (var i = 0; i < moviveis.length && falta > 0; i++) {
          g.sugeridas.push(moviveis[i]);
          falta -= pontosDe(moviveis[i]);
        }
      }
      g.frentes = Object.keys(g.frentes).map(function (k) { return fecha(g.frentes[k]); })
        .sort(function (a, b) {
          if ((a.frente === SEM) !== (b.frente === SEM)) return a.frente === SEM ? -1 : 1;   // a frente geral primeiro
          return a.frente.localeCompare(b.frente, 'pt-BR');
        });
      return g;
    });
  }

  /* ═══ A SPRINT PELA DATA DO USUÁRIO ════════════════════════════════════════
   *
   * "Sempre vou pôr a data do usuário após o fechamento da sprint, ou seja,
   *  tudo que for datado na segunda, a demanda faz parte da sprint da semana
   *  anterior (seg a sexta — entrega próxima segunda)."
   *
   * A DATA DO USUÁRIO É O DIA SEGUINTE AO FIM DO TRABALHO. A sprint dela é a
   * do DIA ÚTIL ANTERIOR: segunda → sexta da semana passada; terça a sexta →
   * a própria semana. Feriado e fim de semana são pulados — a segunda depois de
   * uma sexta de feriado volta para a quinta.                               */
  function sprintDaEntrega(dataUsuario, feriados) {
    var s = iso(dataUsuario);
    if (!s) return '';
    var fer = {};
    (feriados || []).forEach(function (f) {
      fer[iso(f && typeof f === 'object' ? f.data : f)] = true;
    });
    var d = new Date(s + 'T12:00:00Z');
    for (var i = 0; i < 15; i++) {
      d.setUTCDate(d.getUTCDate() - 1);
      var dow = d.getUTCDay();
      var dia = d.toISOString().slice(0, 10);
      if (dow !== 0 && dow !== 6 && !fer[dia]) return rotuloDeData(dia, feriados);
    }
    return '';
  }

  /** A sprint seguinte a esta, pelo calendário — para onde vai a sugestão. */
  function sprintSeguinte(rotulo, feriados) {
    var r = txt(rotulo);
    if (!rotuloValido(r)) return '';
    var faixa = faixaDaSprint(r, feriados);
    if (!faixa) return '';
    var d = new Date(faixa.ate + 'T12:00:00');
    for (var i = 0; i < 10; i++) {
      d.setDate(d.getDate() + 1);
      var s = rotuloDeData(d.toISOString().slice(0, 10), feriados);
      if (s && s !== r) return s;
    }
    return '';
  }

  /** O BACKLOG DA SPRINT para o PO direcionar: o que está nela e ainda não
   *  começou, agrupado por dev ("" = sem dev). Prioritárias primeiro. */
  function backlogDaSprint(dados, rotulo, etapaDe, trilha) {
    var r = txt(rotulo);
    var grupos = {};
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || m.oculto || m.mesclado_em || !naSprint(m, r) || !daTrilha(m, trilha)) return;
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (ETAPAS_VITRINE.indexOf(e) < 0 && e !== 'planejado') return;
      var k = txt(m.dev);
      (grupos[k] = grupos[k] || []).push({ m: m, etapa: e,
                                           prioritaria: ehPrioritariaDaSprint(m, r) });
    });
    return Object.keys(grupos).sort(function (a, b) {
      if (!a !== !b) return a ? 1 : -1;          // sem dev primeiro: é o que direcionar
      return a.localeCompare(b, 'pt-BR');
    }).map(function (k) {
      return { dev: k, itens: grupos[k].sort(function (x, y) {
        if (x.prioritaria !== y.prioritaria) return x.prioritaria ? -1 : 1;
        return pontosDe(y.m) - pontosDe(x.m);
      }) };
    });
  }

  function naPoolDoTime(dados, m) {
    var s = doPO(m);
    if (!s) return false;
    if (txt((m || {}).dev)) return false;
    return situacaoDaSprint(dados, s) === 'em_curso';
  }

  /** A SPRINT JÁ TERMINOU? Pelo último dia útil dela.
   *
   *  É o que decide se o aviso de "falta fechar" aparece. Sexta-feira à tarde a
   *  sprint ainda está correndo; o aviso é de sábado em diante. */
  function sprintVencida(rotulo, hoje, feriados) {
    var r = txt(rotulo);
    if (!rotuloValido(r)) return false;
    var mes = +r.slice(3, 5), ano = +r.slice(6, 10);
    var lista = sprintsDoMes(ano, mes, feriados);
    var achou = null;
    lista.forEach(function (s) { if (s.rotulo === r) achou = s; });
    if (!achou) return false;
    return (iso(hoje) || new Date().toISOString().slice(0, 10)) > achou.ate;
  }

  /** AS SPRINTS QUE ESPERAM FECHAMENTO: já terminaram, têm demanda, e ninguém
   *  fechou. Ordenadas da mais antiga para a mais nova — a mais velha é a que
   *  pesa, e deixá-la por último seria enterrá-la na lista. */
  function pendentesDeFechamento(dados, hoje, feriados, etapaDe) {
    var vistos = {};
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || m.oculto || m.mesclado_em) return;
      var s = doPO(m);
      if (s) vistos[s] = true;
    });
    return Object.keys(vistos)
      .filter(function (s) {
        return sprintVencida(s, hoje, feriados) && !estaFechada(dados, s);
      })
      .map(function (s) {
        /* O AVISO CONTA O QUE FALTA DECIDIR, e não quantas demandas a sprint
           teve. "S2-11 não foi fechada · 12 demandas" assusta à toa quando
           nove delas entregaram; o número que importa é o das que precisam de
           destino e motivo, porque é esse o trabalho que o botão pede. */
        var b = balancoDaSprint(dados, s, etapaDe);
        return { rotulo: s, pendentes: b.pendentes.length,
                 entregues: b.entregues.length, aguardando: b.aguardando.length };
      })
      .sort(function (a, b) { return chaveOrdem(a.rotulo) < chaveOrdem(b.rotulo) ? -1 : 1; });
  }

  /** `S2-11-2026` → `2026-11-2`, que ordena como texto.
   *  Comparar os rótulos crus poria `S1-01-2027` antes de `S5-12-2026`. */
  function chaveOrdem(r) {
    var s = txt(r);
    return rotuloValido(s) ? s.slice(6, 10) + '-' + s.slice(3, 5) + '-' + s.slice(1, 2) : s;
  }

  /* ═══ NA VALIDAÇÃO DA ÁREA, FORA DO PLACAR (05/11/2026) ════════════════════
   *
   * "A partir do momento que a task entrar em validação da área não deverá ser
   *  mais contabilizada no fechamento da sprint (caso ela volte para o dev — Em
   *  andamento deverá voltar a fazer parte da sprint e caso volte já na próxima
   *  sprint, entra como atraso)."
   *
   * - NA ÁREA: some do placar, do ranking e do balanço da sprint — nem no total,
   *   nem como entregue, nem como pendente. O % é do que ficou com o dev e o PM/PO.
   * - VOLTOU NA MESMA SPRINT: a etapa volta a ser Em andamento e ela volta a
   *   contar sozinha — nada a fazer aqui.
   * - VOLTOU DEPOIS QUE A SPRINT ACABOU: o servidor a repassa para a sprint
   *   corrente com a marca `devolvida_area` no histórico (ver
   *   `rolaDevolvidaDaArea` no Worker). O passo conta como pulo — é o atraso — e
   *   na sprint de onde ela saiu continua FORA do placar, como estava quando
   *   entrou na área: sair por devolução não é "saiu sem entregar".          */
  function naArea(etapa) { return txt(etapa) === 'validacao_area'; }
  function saiuPelaArea(m, rotulo) {
    var r = txt(rotulo);
    return historico(m).some(function (h) { return h && h.devolvida_area && txt(h.de) === r; });
  }

  /* ═══ A VIRADA DO DIA (PRD RF-15 a RF-17, 16/11/2026) ═════════════════════
   *
   * "S1-11 e S2-11 terminaram e não foram fechadas", e a S3-11 ainda montava
   * na segunda de manhã, escondendo tarefas do time. Fechar e iniciar são
   * gestos da área de produto, e continuam sendo — esta função só diz, para o
   * dia de hoje, o que a virada pede, para o Início lembrar no dia certo:
   *
   *   fecharHoje   hoje é o último dia útil da sprint atual e ela não fechou:
   *                { rotulo, pendentes, pausadas, vencidas, semDestino }
   *   iniciarHoje  a sprint atual já começou no calendário e ninguém a iniciou:
   *                { rotulo, comDono, semDono, vencidas, pausadas }
   *                (fica até ser iniciada, e não só no primeiro dia: sem isso,
   *                quem chega na terça perdia o convite)
   *   vencidasAbertas  sprints anteriores que terminaram e não fecharam
   *                (`pendentesDeFechamento`, sem a atual)
   *
   * `opts.prazo` (PRAZO) conta as vencidas, como em `iniciar`: sem ele, zero —
   * contar com uma regra adivinhada mentiria no checklist.                   */
  function viradaDoDia(dados, hoje, feriados, etapaDe, opts) {
    var o = opts || {};
    var dia = iso(hoje) || new Date().toISOString().slice(0, 10);
    var atual = rotuloDeData(dia, feriados);
    var fx = faixaDaSprint(atual, feriados);
    var sit = atual ? situacaoDaSprint(dados, atual) : '';
    var P = o.prazo && typeof o.prazo.estaAtrasada === 'function' ? o.prazo : null;
    var etapa = function (m) { return etapaDe ? etapaDe(m) : txt(m.status_planejamento); };
    var fechar = null;
    if (fx && dia === fx.ate && sit !== 'fechada') {
      var pend = balancoDaSprint(dados, atual, etapaDe).pendentes;
      var pausada = function (m) { return !!txt(m.pausado_em); };
      fechar = { rotulo: atual, pendentes: pend.length,
                 pausadas: pend.filter(pausada).length,
                 vencidas: P ? pend.filter(function (m) { return P.estaAtrasada(m, etapa(m), dia); }).length : 0,
                 semDestino: pend.filter(function (m) { return !pausada(m); }).length };
    }
    var iniciar = null;
    if (fx && dia >= fx.de && sit === 'montando') {
      // O que ENTRA no trabalho da semana: concluida e negada ja nao pedem nada.
      var naS = demandasDaSprint(dados, atual).filter(function (m) { return ['concluido', 'negada'].indexOf(etapa(m)) < 0; });
      iniciar = { rotulo: atual,
                  comDono: naS.filter(function (m) { return !!txt(m.dev); }).length,
                  semDono: naS.filter(function (m) { return !txt(m.dev); }).length,
                  vencidas: P ? vencidasParaPriorizar(dados, atual, dia, { prazo: P, etapaDe: etapaDe })
                    .filter(function (m) { return doPO(m) !== atual; }).length : 0,
                  pausadas: pausadasParaTransbordar(dados, atual, { etapaDe: etapaDe }).length };
    }
    var vencidas = pendentesDeFechamento(dados, dia, feriados, etapaDe).filter(function (p) { return p.rotulo !== atual; });
    return { atual: atual, fecharHoje: fechar, iniciarHoje: iniciar, vencidasAbertas: vencidas };
  }

  /** O QUE SOBROU NA SPRINT — o que o fechamento precisa decidir.
   *
   *  `entregues` são as concluídas pelo PM/PO; `aguardando` o dev já entregou e
   *  falta a validação (os pontos delas ainda não contam — ver `capacidade.js`);
   *  `pendentes` é o que não saiu e precisa de destino e motivo.               */
  function balancoDaSprint(dados, rotulo, etapaDe) {
    var saida = { entregues: [], aguardando: [], pendentes: [] };
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || m.oculto || m.mesclado_em) return;
      if (!naSprint(m, rotulo) || !contaNaSprint(m, rotulo)) return;
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (naArea(e)) return;                 // na área: fora do fechamento
      if (validadaPeloPO(e)) saida.entregues.push(m);   // Release: o PM/PO ja aprovou
      else if (e === 'validacao' || e === 'analise_qa') saida.aguardando.push(m);
      else if (e !== 'negada') saida.pendentes.push(m);
    });
    return saida;
  }

  function problemaNoMotivoCarry(txtMotivo) {
    var t = txt(txtMotivo);
    if (!t) return 'Escreva por que ela não entregou.';
    if (t.length < MIN_MOTIVO_CARRY) {
      return 'Diga em poucas palavras o que aconteceu (ao menos ' +
             MIN_MOTIVO_CARRY + ' caracteres).';
    }
    return '';
  }

  /** FECHA A SPRINT.
   *
   *  `decisoes` é `{ [id]: { destino, motivo } }` — `destino` é o rótulo da
   *  próxima sprint ou `''` para devolver ao backlog.
   *
   *  CONFERE TUDO ANTES DE MEXER EM QUALQUER COISA. Uma decisão sem motivo no
   *  meio da lista deixaria metade das demandas movidas e a sprint aberta, e
   *  ninguém saberia onde parou. */
  function fechar(dados, rotulo, quem, hoje, decisoes, etapaDe) {
    var r = txt(rotulo);
    if (!rotuloValido(r)) return { ok: false, erro: 'Sprint inválida.' };
    if (estaFechada(dados, r)) {
      return { ok: false, erro: 'A sprint ' + rotuloCurto(r) + ' já foi fechada.' };
    }
    var bal = balancoDaSprint(dados, r, etapaDe);
    var dec = decisoes || {};
    var erros = [];
    bal.pendentes.forEach(function (m) {
      var d = dec[m.id] || {};
      var destino = txt(d.destino);
      if (destino && !rotuloValido(destino)) {
        erros.push((m.codigo || m.id) + ': destino inválido.');
        return;
      }
      if (destino === r) {
        erros.push((m.codigo || m.id) + ': não dá para empurrar para a própria sprint.');
        return;
      }
      if (destino && estaFechada(dados, destino)) {
        erros.push((m.codigo || m.id) + ': ' + rotuloCurto(destino) + ' já está fechada.');
        return;
      }
      var p = problemaNoMotivoCarry(d.motivo);
      if (p) erros.push((m.codigo || m.id) + ': ' + p);
    });
    if (erros.length) return { ok: false, erro: erros.join('\n'), erros: erros };

    var pausadas = {};   // antes do carry-over: ver `fotoDoFechamento`
    var antesDoCarry = placarDaSprint(dados, r, etapaDe, '', { tudo: true });
    ((antesDoCarry.itens || {}).pausadas || []).forEach(function (m) { pausadas[m.id] = true; });

    var carry = [];
    bal.pendentes.forEach(function (m) {
      var d = dec[m.id] || {};
      var destino = txt(d.destino);
      var motivo = txt(d.motivo);
      /* MOVE PELO CAMINHO NORMAL, e não escrevendo os campos aqui: é
         `repassar` quem conta o pulo e monta o histórico, e é por ele que a
         demanda "entra atrasada". Uma segunda escrita destes campos seria a
         chance de o pulo deixar de ser contado justamente no fechamento, que é
         onde ele importa.
         `fechando: true` passa por cima da trava da sprint que está sendo
         fechada AGORA — ela só vira fechada ao fim desta função. */
      if (destino) {
        repassar(m, destino, quem, hoje, { fechadas: [] });
      } else {
        /* A VOLTA AO BACKLOG TAMBÉM É REGISTRADA, com `sprint: ''`. Sem esta
           linha o motivo existiria só no registro da sprint, e "por que a
           AX-330 saiu?" não teria resposta olhando o card — que é onde a
           pergunta é feita. `entradas()` ignora esta linha na conta de pulos:
           sair não é rolar. */
        m.sprint_po = '';
        m.sprint_po_em = iso(hoje);
        m.sprint_po_por = txt(quem);
        m.sprint_po_historico = historico(m).concat(
          [{ sprint: '', de: r, em: iso(hoje), por: txt(quem), motivo: motivo, fechamento: r }]);
      }
      /* O MOTIVO ENTRA NO ÚLTIMO PASSO DO HISTÓRICO — junto do pulo que ele
         explica. Guardado só à parte, "por que rolou" e "quando rolou" seriam
         duas listas para casar na mão. */
      var h = historico(m);
      // A marca do fechamento e o que faz a entrada contar como pulo (`pulos`).
      if (destino && h.length) { h[h.length - 1].motivo = motivo; h[h.length - 1].fechamento = r; }
      /* TROCAR O DEV NO FECHAMENTO (22/12/2026): "me dar opcao de trocar o dev".
         Vale para a que segue de sprint e para a que volta ao backlog. */
      var novoDev = txt(d.dev), devAntes = txt(m.dev);
      if (novoDev && novoDev !== devAntes) m.dev = novoDev;
      var item = { id: m.id, codigo: m.codigo || m.id, destino: destino, motivo: motivo, pulos: pulos(m) };
      if (novoDev && novoDev !== devAntes) { item.dev_de = devAntes; item.dev = novoDev; }
      carry.push(item);
    });

    /* A REABERTA DE OUTRA SPRINT SEGUE NO QUADRO (14/12/2026). Ela está no quadro
       desta sprint só para o dev a ver; não conta aqui (`reabertaDe`). Ainda
       aberta no fechamento, vai para o quadro da seguinte — sem motivo, porque
       não é pendência desta, e fora do carry. Senão ficaria numa sprint fechada,
       fora da janela do dev. */
    var seguinte = sprintSeguinte(r, (dados || {}).feriados || []);
    var levadas = [];
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || doPO(m) !== r || !reabertaDeOutra(m, r)) return;
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (ETAPAS_REENTREGUE.indexOf(e) >= 0 || e === 'negada' || !seguinte) return;
      if (repassar(m, seguinte, quem, hoje, { fechadas: [] }).ok) {
        var hh = historico(m);
        if (hh.length) hh[hh.length - 1].motivo = 'Reaberta fora do prazo da ' + txt(reabertaDe(m).sprint) + ': segue no quadro da seguinte.';
        levadas.push(m.id);
      }
    });

    /* ESCREVE NO REGISTRO QUE JÁ EXISTE, se a sprint foi iniciada. Empurrar uma
       segunda entrada com o mesmo rótulo deixaria duas verdades sobre a mesma
       semana, e `registroDe` devolveria a última — perdendo quem a iniciou. */
    if (!Array.isArray(dados.sprints)) dados.sprints = [];
    var reg = registroDe(dados, r);
    if (!reg) { reg = { rotulo: r }; dados.sprints.push(reg); }
    reg.em = iso(hoje);
    reg.por = txt(quem);
    reg.carry = carry;
    /* A FOTO, depois do carry-over e do carimbo: é o número apresentado, e é
       ele que a sprint fechada mostra daqui em diante (ver `fotoDoFechamento`). */
    var foto = fotoDoFechamento(dados, r, etapaDe, pausadas);
    if (foto) { foto.em = iso(hoje); reg.foto = foto; }
    return { ok: true, fechados: carry.length, reabertasLevadas: levadas,
             entregues: bal.entregues.length, aguardando: bal.aguardando.length };
  }

  /* ═══ O PLACAR DA SPRINT ══════════════════════════════════════════════════
   *
   * "Mostre a pontuação, qt de itens validados PM/PO e o % de cumprimento de
   *  toda SPRINT. A contagem deve ser feita sobre todas as tasks que estão na
   *  sprint; caso entre, somar."
   *
   * ───────────────────────────────────────────────────────────────────────────
   * O DENOMINADOR VEM DO HISTÓRICO, E NÃO DO CAMPO `sprint_po`. É a decisão
   * que faz o número ser verdade.
   *
   * O FECHAMENTO TIRA DA SPRINT quem não entregou — é o carry-over. Contando
   * pelo campo atual, toda sprint fechada marcaria 100% por construção: o que
   * falhou já não está lá para ser contado. O placar diria que a semana foi
   * perfeita exatamente porque ela não foi.
   *
   * `sprint_po_historico` guarda cada entrada, então "esteve nesta sprint" é
   * uma pergunta respondível para sempre. E ela também atende o "caso entre,
   * somar": demanda que o PO empurra para dentro na quarta-feira entra no
   * denominador da mesma forma — não dá para melhorar o percentual escolhendo
   * a hora de alocar.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * O NUMERADOR É "CONCLUÍDA E AINDA AQUI".
   *
   * Demanda que rolou para a S3 e foi concluída lá não é entrega da S2 — ela é
   * justamente o que a S2 deixou de fazer. Então sair da sprint sem concluir
   * conta no denominador e nunca no numerador, que é o que transforma o pulo em
   * custo visível em vez de um card que some.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * DOIS PERCENTUAIS, E ISSO É DELIBERADO.
   *
   * O Fernando pediu a contagem por TASK, e é ela que manda — `pct`. Mas duas
   * entregas de 34 pontos com oito ajustes de 1 ponto pendentes dariam 20%
   * numa semana em que quase todo o trabalho saiu. `pctPontos` fica ao lado
   * como leitura, e a tela diz qual é qual. É a mesma razão pela qual
   * `capacidade.js` mostra o rótulo em pontos quando o percentual estouraria.
   *
   * SEM PONTUAÇÃO, `pctPontos` É `null` e não zero: zero afirmaria que nada
   * saiu, quando a verdade é que não dá para medir em pontos.               */

  /** Esta demanda esteve nesta sprint, alguma vez? */
  function esteveNaSprint(m, rotulo) {
    var s = txt(rotulo);
    if (!s) return false;
    if (doPO(m) === s) return true;
    return entradas(m).some(function (e) { return txt(e.sprint) === s; });
  }

  /** TODAS AS DEMANDAS QUE PASSARAM POR ESTA SPRINT — de uma trilha, se pedida. */
  function demandasDaSprint(dados, rotulo, trilha) {
    return ((dados || {}).melhorias || []).filter(function (m) {
      return m && !m.oculto && !m.mesclado_em && esteveNaSprint(m, rotulo) &&
             daTrilha(m, trilha) && contaNaSprint(m, rotulo);
    });
  }

  function pontosDe(m) {
    var n = Number((m || {}).poker_pontos);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }


  /* ═══ A ENTREGA PELA PRIMEIRA IDA PARA VALIDAÇÃO (05/11/2026) ═══════════════
   *
   * "Só conta entregue após aprovação PM/PO; para sprint deve considerar a
   *  partir do momento que o dev coloca em validação da área ou validação
   *  PM/PO. Ajustar em todas as visões." E antes: "reentrega deve contar 1
   *  única entrega".
   *
   * ENTREGUE = CONCLUÍDA pelo PM/PO. A SPRINT dela = a do dia em que o dev a
   * levou para validação (área ou PM/PO) PELA PRIMEIRA VEZ. Concluída numa
   * sprint posterior conta na sprint da ida, retroativamente; enquanto o
   * PM/PO não aprova, ela fica "aguardando aprovação" naquela sprint.
   *
   * O DIA vem de `primeira_validacao_em` (carimbo do servidor, gravado uma vez
   * só). Sem ele, o menor entre `validacao_area_em` e `entregue_em` — o
   * `entregue_em` recarimba a cada reentrega, então sozinho jogaria a entrega
   * para a sprint da reentrega.
   *
   * VALE DAQUI PARA A FRENTE (`REGRA_ENTREGA_DESDE`): sprint e mês já
   * apresentados não mudam de número por troca de regra — o mesmo corte de
   * `capacidade.js` (REGRA_PONTOS_DESDE). */
  var REGRA_ENTREGA_DESDE = '2026-11-01';

  /* A ESTEIRA DE QA NA SPRINT (22/12/2026): "quando o dev movimentar para
   * Analise QA, deve-se considerar demanda entregue a nao ser que volte. A
   * regra da entrega esta em Validacao da area, Validacao PM/PO e Release;
   * agora aumenta Analise QA e Validacao da release." A Analise QA conta como
   * entrega aguardando validacao, como a area e o PM/PO (pontos so depois do
   * PM/PO); o Teste de Release vem depois do PM/PO, como a Release. Devolvida
   * ao dev, volta a Em andamento e deixa de contar — a regra de sempre. */
  var ETAPAS_AGUARDANDO = ['analise_qa', 'validacao_area', 'validacao'];
  var ETAPAS_VALIDADAS = ['release', 'teste_release', 'concluido'];
  function aguardaValidacao(e) { return ETAPAS_AGUARDANDO.indexOf(txt(e)) >= 0; }
  function validadaPeloPO(e) { return ETAPAS_VALIDADAS.indexOf(txt(e)) >= 0; }

  function primeiraIdaValidacao(m) {
    var pv = iso((m || {}).primeira_validacao_em);
    if (pv) return pv;
    var a = iso((m || {}).validacao_area_em), e = iso((m || {}).entregue_em);
    if (a && e) return a < e ? a : e;
    return a || e || '';
  }

  /* A ULTIMA IDA PARA VALIDACAO (28/12/2026): "usar a regra da última ida para
     validação e não a primeira". Vale para a ida a partir de 28/12 (S5-12): o que
     ja foi apresentado nao muda. A data sai da trilha de etapas (`qa_trilha`): a
     ultima passagem de uma etapa aberta para uma entregue; passar do QA para a area
     ou da area para o PM/PO nao e nova entrega. O `entregue_em` so serve com HORA:
     ao concluir, a tela grava nele a data da conclusao, sem hora. */
  var REGRA_ULTIMA_IDA_DESDE = '2026-12-28';
  var IDA_ENTREGUES = ['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release', 'concluido'];
  function diaBR(v) {
    var s = String(v == null ? '' : v);
    if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return '';
    var t = s.length > 10 ? Date.parse(s) : NaN;
    return isNaN(t) ? s.slice(0, 10) : new Date(t - 3 * 36e5).toISOString().slice(0, 10);
  }
  function idaQueConta(m) {
    var pri = primeiraIdaValidacao(m), ult = '';
    if (!pri) return '';
    (Array.isArray((m || {}).qa_trilha) ? m.qa_trilha : []).forEach(function (t) {
      if (!t || !t.de || IDA_ENTREGUES.indexOf(t.para) < 0 || IDA_ENTREGUES.indexOf(t.de) >= 0) return;
      var d = diaBR(t.em);
      if (d > ult) ult = d;
    });
    var e = String((m || {}).entregue_em || '');
    if (e.length > 10 && diaBR(e) > ult) ult = diaBR(e);
    return ult >= REGRA_ULTIMA_IDA_DESDE && ult > pri ? ult : pri;
  }

  /** A sprint em que a entrega conta — '' quando não há ida para validação
   *  ou ela é anterior à regra (aí vale a regra antiga, pela sprint marcada).
   *
   *  A SPRINT DA FLAG, ENQUANTO ELA ESTIVER ABERTA (23/11/2026): "mandei hoje
   *  (segunda) para validação tarefas da S3-11 e elas foram contabilizadas na
   *  S4-11, mesmo com a flag da S3. As que são aprovadas com a sprint aberta
   *  são da sprint da flag, e não da próxima." A sprint de segunda a sexta
   *  termina antes de o PM/PO fechá-la; o que o dev entrega nesse intervalo
   *  ainda é trabalho da sprint da flag. Então: se a demanda está marcada numa
   *  sprint ANTERIOR à do dia da ida e essa sprint não estava fechada naquele
   *  dia, a entrega conta nela. `fech` = `fechamentoEm(dados)`; sem ele, a
   *  regra só pela data, como antes. */
  function sprintDaIdaValidacao(m, feriados, fech) {
    var d = idaQueConta(m);
    if (!d || d < REGRA_ENTREGA_DESDE) return '';
    var peloDia = rotuloDeData(diaUtilAteHoje(d, feriados), feriados);
    var flag = doPO(m);
    if (fech && rotuloValido(flag) && peloDia && chaveOrdem(flag) < chaveOrdem(peloDia)) {
      var fe = fech[flag];
      if (!fe || (d <= fe && !depoisDoFechamento(m, flag, d, fech))) return flag;
    }
    return sprintAbertaNaEntrega(m, peloDia, d, feriados, fech);
  }

  /* ENTREGUE COM A SPRINT JA FECHADA (28/12/2026): "deverá fazer parte da sprint
     tudo que foi encerrado dentro da sprint aberta". A S4-12 fechou no domingo
     27/12; onze entregas do mesmo domingo, depois do fechamento, recuavam para a
     S4-12 (regra do fim de semana), que nao as tinha na foto, e a S5-12 as
     recusava por serem "da S4": nao contavam em sprint nenhuma. A entrega feita
     depois do fechamento conta na sprint seguinte, a que estava aberta.

     A FOTO decide o dia do fechamento, porque os carimbos sao por dia: entregue
     na foto ('v', 'a', 'p') e de antes; fora dela, ou em curso nela, e de depois.
     Sem foto (sprint fechada antes desta regra), nada muda. A que entrou na
     fechada com o registro `fechado_fora_do_prazo` conta na flutuante dela.
     Espelho no Worker: `sprintAbertaNaEntregaW`. */
  function depoisDoFechamento(m, rotulo, d, fech) {
    var foto = fotoDe(fech, rotulo), fe = fech && fech[rotulo];
    if (!foto || !fe || d < fe || concluidaForaDoPrazo(m, rotulo)) return false;
    if (d > fe) return true;   // entregue de novo num dia depois do fechamento (28/12/2026)
    return ['v', 'a', 'p'].indexOf(foto[(m || {}).id]) < 0;
  }
  function sprintAbertaNaEntrega(m, rotulo, d, feriados, fech) {
    var r = rotulo;
    for (var i = 0; r && i < 6 && depoisDoFechamento(m, r, d, fech); i++) {
      r = sprintSeguinte(r, feriados) || r;
    }
    return r;
  }

  /* IDA PARA VALIDAÇÃO NO FIM DE SEMANA OU FERIADO É DA SEMANA TRABALHADA
     (08/11/2026): "validação da área não deveria contar como entrega faltando
     para sprint". Três demandas foram para a validação no sábado e no domingo
     depois do fim da S1-11 e caíam na S2-11 — na S1-11 viravam "faltando".
     A entrega é do trabalho da semana que acabou: recua para o último dia útil.
     Só a âncora da entrega muda; `rotuloDeData` segue jogando datas de prazo
     no fim de semana para a sprint seguinte, como no gantt. */
  function diaUtilAteHoje(d, feriados) {
    var fer = {};
    (feriados || []).forEach(function (f) { fer[iso(f && typeof f === 'object' ? f.data : f)] = true; });
    var dt = new Date(d + 'T12:00:00Z');
    for (var i = 0; i < 10; i++) {
      var dow = dt.getUTCDay(), s = dt.toISOString().slice(0, 10);
      if (dow !== 0 && dow !== 6 && !fer[s]) return s;
      dt.setUTCDate(dt.getUTCDate() - 1);
    }
    return d;
  }

  /** A regra nova vale para esta sprint? Pelo último dia dela. */
  function sprintNoRegimeDeEntrega(rotulo, feriados) {
    var f = faixaDaSprint(rotulo, feriados);
    return !!f && f.ate >= REGRA_ENTREGA_DESDE;
  }

  /** A SITUAÇÃO DA DEMANDA NESTA SPRINT, pela regra nova:
   *    'entregue'   — foi para validação nesta sprint e o PM/PO concluiu;
   *    'aguardando' — foi para validação nesta sprint e ainda não foi aprovada
   *                   (na área, no PM/PO ou devolvida para ajuste);
   *    'em_curso'   — está nesta sprint e ainda não foi para validação;
   *    'saiu'       — esteve aqui e foi para validação numa sprint posterior,
   *                   ou rolou para outra sprint sem ir;
   *    null         — não é desta sprint (inclusive a que foi para validação
   *                   numa sprint ANTERIOR: a entrega é de lá).            */
  function situacaoNaSprint(m, rotulo, etapa, feriados, fech) {
    var r = txt(rotulo);
    var e = txt(etapa);
    if (!m || !r) return null;
    /* SPRINT FECHADA COM FOTO: a situação é a do fechamento (ver `fotoDe`). */
    var foto = fotoDe(fech, r);
    if (foto) {
      var k = foto[m.id];
      if (!k) return null;
      if (k === 'v') return 'entregue';
      if (k === 'a') return (validadaPeloPO(e) && !concluidaForaDoPrazo(m, r)) ? 'entregue' : 'aguardando';
      if (k === 'p' || k === 'c') return 'em_curso';
      return 'saiu';   // 's' transbordou, 'r' replanejada (fora do total, pelo `carry`)
    }
    // Reaberta depois do fechamento de outra sprint: não é desta (ver `reabertaDe`).
    if (reabertaDeOutra(m, r)) return null;
    if (e === 'negada') return null;
    /* LANCADO FORA DO PRAZO CONTA SO NA SPRINT REGISTRADA (08/11/2026). A ida
       para validacao dessas demandas foi carimbada no dia do lancamento, e a
       regra acima a poria TAMBEM na sprint daquele dia — a mesma entrega em
       duas sprints. O registro e a decisao explicita de onde ela conta. */
    var lf = m.lancado_fora_do_prazo;
    if (lf && typeof lf === 'object' && txt(lf.sprint)) {
      if (txt(lf.sprint) !== r) return null;
      return validadaPeloPO(e) ? 'entregue'
           : aguardaValidacao(e) ? 'aguardando' : 'em_curso';
    }
    var ida = sprintDaIdaValidacao(m, feriados, fech);
    if (ida === r) {
      /* FECHADA FORA DO PRAZO (10/12/2026): "quando a sprint estiver fechada e
         tiver item dela, fechar sem comprometer o fechamento — item da sprint X,
         fechado fora do prazo, fica fora da contagem do fechamento". Vale para a
         demanda que ENTROU na sprint fechada pela sprint da entrega (o registro
         `fechado_fora_do_prazo`, carimbado ao entrar): ela segue contando como
         estava no fechamento — entregue para validacao —, e a conclusao depois
         dele nao soma fechada nem pontos na sprint fechada. */
      if (e === 'concluido' && concluidaForaDoPrazo(m, r)) return 'aguardando';
      if (validadaPeloPO(e)) return 'entregue';
      /* Devolvida para ajuste já não está em validação: volta a ser item em
         aberto da sprint (regra de 06/11 — "em validação conta como entrega"). */
      return aguardaValidacao(e) ? 'aguardando' : 'em_curso';
    }
    if (!esteveNaSprint(m, r)) return null;
    /* DEVOLVIDA E LEVADA PARA ESTA SPRINT (10/12/2026): "conta como item em
       aberto; quando for entregue de novo, conta como entregue aqui, sem somar
       nova entrega". A AX-1126 foi para validacao em 27/11, voltou, rolou ate a
       S2-12 em andamento e nao aparecia em sprint nenhuma como aberta. O sinal e
       ter ENTRADO nesta sprint DEPOIS da primeira ida: demanda ja entregue nao
       recebe sprint posterior (`sprintDaEntregaFeita`, `repassar` e o Worker), entao
       so entra assim quem foi reaberta. A data da entrega nao muda. */
    /* So em sprint ABERTA: sprint fechada e fechada, e o numero apresentado nao muda depois. */
    if (ida && chaveOrdem(ida) < chaveOrdem(r)) {
      return doPO(m) === r && !(fech && fech[r]) && entrouDepoisDaEntrega(m, r) ? situacaoPelaEtapa(e) : null;
    }
    if (ida) return 'saiu';
    if (doPO(m) !== r) return 'saiu';
    if (validadaPeloPO(e)) return 'entregue';   // concluída direto, sem passar por validação
    // Na validação sem data nenhuma (dado antigo, de antes dos carimbos): já saiu da mão do dev.
    if (aguardaValidacao(e)) return 'aguardando';
    return 'em_curso';
  }

  /** Entrou na sprint fechada `r` pela sprint da entrega (`fechado_fora_do_prazo`)? */
  function concluidaForaDoPrazo(m, r) {
    var f = (m || {}).fechado_fora_do_prazo;
    return !!f && typeof f === 'object' && txt(f.sprint) === txt(r);
  }
  function situacaoPelaEtapa(e) {
    return validadaPeloPO(e) ? 'entregue' : aguardaValidacao(e) ? 'aguardando' : 'em_curso';
  }
  /** Entrou na sprint `r` depois do dia da primeira ida para validacao? */
  function entrouDepoisDaEntrega(m, r) {
    var d = idaQueConta(m);
    if (!d) return false;
    var dela = entradas(m).filter(function (x) { return txt(x.sprint) === r; });
    var em = dela.length ? iso(dela[dela.length - 1].em) : iso((m || {}).sprint_po_em);
    return !!em && em > d;
  }

  /** A SPRINT DA ENTREGA DE QUEM JA SAIU DA MAO DO DEV (10/12/2026): em
   *  validacao (area ou PM/PO) ou concluida, e a sprint da primeira ida para
   *  validacao; '' se a demanda esta aberta, nao tem data ou tem o registro de
   *  "lancado fora do prazo". Uma demanda assim nao recebe sprint POSTERIOR a
   *  essa (`repassar`, e o Worker em `ancoraSprintNaEntrega`): senao o quadro a
   *  mostra numa sprint e a conta a poe em outra. */
  function sprintDaEntregaFeita(m, feriados, fech) {
    var e = txt((m || {}).status_planejamento);
    if (!aguardaValidacao(e) && !validadaPeloPO(e)) return '';
    var lf = (m || {}).lancado_fora_do_prazo;
    if (lf && typeof lf === 'object' && txt(lf.sprint)) return '';
    // `fech` so para a entrega feita depois do fechamento (`sprintAbertaNaEntrega`).
    return sprintAbertaNaEntrega(m, sprintDaIdaValidacao(m, feriados, null), idaQueConta(m), feriados, fech);
  }

  /** ONDE ESTA DEMANDA CONTA, quando nao e na sprint do quadro (a do PO).
   *  { sprint, dia } ou null. E o que o Kanban e a tela da Sprint mostram
   *  para a diferenca entre "esta no quadro" e "conta aqui" nao ser surpresa. */
  function ondeConta(dados, m, etapaDe) {
    var r = doPO(m);
    if (!r || !m || ehEpico(m)) return null;
    var fer = (dados || {}).feriados || [], fech = fechamentoEm(dados);
    var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
    if (e === 'negada' || !sprintNoRegimeDeEntrega(r, fer)) return null;
    if (situacaoNaSprint(m, r, e, fer, fech)) return null;
    var ida = sprintDaIdaValidacao(m, fer, fech);
    return ida && ida !== r ? { sprint: ida, dia: idaQueConta(m) } : null;
  }

  /** As demandas que contam nesta sprint pela regra nova — as que estiveram
   *  nela e as que foram para validação nela, vindas de onde for. */
  /* PAUSADA CONTA COMO ENTREGUE (08/11/2026): "pausada (=entregue)". A
     demanda pausada ainda em aberto sai da coluna do que falta e entra na das
     entregas da sprint — quem pausou nao pode pesar contra o cumprimento. */
  /* REPLANEJADA x TRANSBORDOU (13/11/2026).
   * "Do Paullymax eu realoquei para a proxima sprint pelo fato dele estar
   * ausente e na imagem esta contando." A task que o PM/PO leva para outra
   * sprint DURANTE esta e replanejamento: sai do total desta. A que foi levada
   * no FECHAMENTO por nao ter sido concluida (a lista `carry` do fechamento,
   * o "transbordou") continua contando como nao entregue — senao o proprio
   * fechamento deixaria toda sprint com 100%. */
  function transbordouNoFechamento(dados, rotulo, m) {
    var r = txt(rotulo);
    var reg = ((dados || {}).sprints || []).filter(function (x) { return x && txt(x.rotulo) === r; })[0];
    var carry = (reg && Array.isArray(reg.carry)) ? reg.carry : [];
    return carry.some(function (c) { return c && ((c.id && c.id === m.id) || (c.codigo && c.codigo === m.codigo)); });
  }
  function replanejadaNaSprint(dados, rotulo, m, sit) {
    var fora = sit !== 'entregue' && sit !== 'aguardando' && sit !== 'pausada' && sit !== 'em_curso';
    return fora && !transbordouNoFechamento(dados, rotulo, m);
  }

  function situacaoComPausa(m, rotulo, etapa, feriados, fech) {
    var foto = fotoDe(fech, rotulo);
    if (foto && m && (foto[m.id] === 'p' || foto[m.id] === 'c')) return foto[m.id] === 'p' ? 'pausada' : 'em_curso';
    var sit = situacaoNaSprint(m, rotulo, etapa, feriados, fech);
    return sit === 'em_curso' && iso((m || {}).pausado_em) ? 'pausada' : sit;
  }

  function semFotos(fech) {
    var o = {};
    Object.keys(fech || {}).forEach(function (k) { o[k] = fech[k]; });
    return o;
  }

  function demandasDaSprintPorEntrega(dados, rotulo, trilha, etapaDe, fechDado) {
    var r = txt(rotulo), fer = (dados || {}).feriados || [], fech = fechDado || fechamentoEm(dados);
    var foto = fotoDe(fech, r);
    if (foto) {
      /* Na foto do fechamento, conta como no dia do fechamento — mesmo mesclada,
         oculta ou APAGADA depois, e com os pontos, o dev e a trilha da foto. */
      var det = (fech._dets || {})[r] || null, vistos = {}, lista = [];
      ((dados || {}).melhorias || []).forEach(function (m) {
        if (!m || !m.id || !foto[m.id]) return;
        vistos[m.id] = true;
        var c = comoNaFoto(m, m.id, det, r);
        if (daTrilha(c, trilha)) lista.push(c);
      });
      Object.keys(foto).forEach(function (id) {
        if (vistos[id]) return;
        var c = comoNaFoto(null, id, det, r);
        if (daTrilha(c, trilha)) lista.push(c);
      });
      return lista;
    }
    return ((dados || {}).melhorias || []).filter(function (m) {
      if (!m || !daTrilha(m, trilha)) return false;
      if (m.oculto || m.mesclado_em || !contaNaSprint(m, r)) return false;
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      var sit = situacaoNaSprint(m, r, e, fer, fech);
      return !!sit;
    });
  }

  /* ═══ O PREVISTO E A CONTA (28/12/2026) ═══════════════════════════════════
   *
   * "A sprint está ficando um resultado muito discrepante." No primeiro dia a
   * S5-12 marcava 39%: 50 de 129, e só 9 eram do que estava na sprint quando
   * ela foi iniciada. O resto era card criado e entregue no dia, reentrega que
   * já valia numa sprint fechada e pausada contada como entregue.
   *
   * "Tudo planejado e tudo que entra tem que contabilizar" (28/12/2026, à noite):
   * da S5-12 em diante a conta é o PREVISTO (a lista gravada ao iniciar,
   * `sprints[].abertura`) MAIS o que entrou depois ('meio'), com as duas partes
   * à vista em `grupos`. Fica ao lado, sem somar:
   *   'reentrega' — já contou como entregue numa sprint fechada (foto v/a);
   *   'pausada'   — parada: nem entregue, nem pendente.
   * A abertura e as fotos não mudam depois de gravadas, então a separação dá o
   * mesmo resultado antes e depois do fechamento. Sprint anterior, em montagem
   * ou sem a lista: a conta de sempre. `opts.tudo` devolve a conta inteira. */
  var PREVISTO_SPRINT = 'S5-12-2026';
  function aberturaDe(dados, rotulo) {
    var r = txt(rotulo);
    if (!rotuloValido(r) || chaveOrdem(r) < chaveOrdem(PREVISTO_SPRINT)) return null;
    var a = (registroDe(dados, r) || {}).abertura;
    return a && a.itens && typeof a.itens === 'object' ? a.itens : null;
  }
  /** { id: true } do que já contou como entregue numa sprint fechada ANTERIOR. */
  function jaContadas(dados, rotulo) {
    var o = {}, k = chaveOrdem(txt(rotulo));
    fechamentos(dados).forEach(function (f) {
      var it = f.foto && f.foto.itens;
      if (!it || !(chaveOrdem(txt(f.rotulo)) < k)) return;
      Object.keys(it).forEach(function (id) { if (it[id] === 'v' || it[id] === 'a') o[id] = true; });
    });
    return o;
  }
  /** (m, pausada) -> 'previsto' | 'meio' | 'reentrega' | 'pausada'; null quando a
   *  sprint não usa a regra do previsto. */
  function separadorDaSprint(dados, rotulo) {
    var ab = aberturaDe(dados, rotulo);
    if (!ab) return null;
    var ja = jaContadas(dados, rotulo), dupla = duasFaixas(rotulo);
    return function (m, pausada) {
      return pausada ? 'pausada' : ja[m.id] ? 'reentrega'
        : (dupla ? faixaDaDemanda(dados, m, rotulo) === 'planejado' : ab[m.id]) ? 'previsto' : 'meio';
    };
  }

  /* ═══ AS DUAS FAIXAS DA SPRINT (30/12/2026) ════════════════════════════════
   *
   * "Preciso ter dois controles de sprint, talvez uma dentro da outra: uma para
   *  projetos e de fato planejado e uma à parte de sustentação e time que pega
   *  demandas por fora." / "Não mude o comportamento e resultados atuais. Será
   *  válido para a próxima sprint."
   *
   * A SPRINT CONTINUA UMA SÓ (datas, início e fechamento). O que se separa, da
   * S1-01-2027 em diante, é a conta:
   *   'planejado'   — o que estava na sprint ao iniciar e não é sustentação sem
   *                   projeto. É o % da sprint.
   *   'sustentacao' — a sustentação sem projeto e tudo que entrou depois do
   *                   início. Mede volume, tempo e quanto da reserva foi usado.
   * Antes de iniciar, a faixa é a do tipo; ao iniciar, ela fica gravada na lista
   * de abertura, com a reserva. Só o produto troca a faixa de um card
   * (`sprint_faixa`, "<sprint>:<faixa>"), e a troca vale só naquela sprint.
   * Nos `grupos` do placar, 'previsto' é o Planejado e 'meio' é a outra faixa. */
  var FAIXAS_DESDE = 'S1-01-2027';
  var FAIXAS = [{ k: 'planejado', nome: 'Planejado' }, { k: 'sustentacao', nome: 'Sustentação e por fora' }];
  var RESERVA_PADRAO = 40;   // % da capacidade
  function duasFaixas(rotulo) {
    var r = txt(rotulo);
    return rotuloValido(r) && chaveOrdem(r) >= chaveOrdem(FAIXAS_DESDE);
  }
  function nomeDaFaixa(k) { var f = FAIXAS.filter(function (x) { return x.k === k; })[0]; return f ? f.nome : ''; }
  function reservaValida(v) {
    var n = v === '' || v == null ? NaN : Number(v);
    return n >= 0 && n <= 100 ? Math.round(n) : RESERVA_PADRAO;
  }
  /** A faixa que o produto escolheu para o card NESTA sprint, ou ''. */
  function faixaEscolhida(m, rotulo) {
    var v = txt((m || {}).sprint_faixa).split(':');
    return v[0] === txt(rotulo) && nomeDaFaixa(v[1]) ? v[1] : '';
  }
  /** A faixa da demanda na sprint; '' quando a sprint não usa as duas faixas. */
  function faixaDaDemanda(dados, m, rotulo) {
    var r = txt(rotulo) || doPO(m);
    if (!m || !duasFaixas(r)) return '';
    var escolha = faixaEscolhida(m, r);
    if (escolha) return escolha;
    var a = (registroDe(dados, r) || {}).abertura;
    if (a && a.itens) {
      if (!a.itens[m.id]) return 'sustentacao';            // entrou depois do início
      if (a.faixas && nomeDaFaixa(a.faixas[m.id])) return a.faixas[m.id];
    }
    return txt(m.tipo) === 'sustentacao' && !txt(m.projeto_id) ? 'sustentacao' : 'planejado';
  }
  /** O produto troca a faixa do card na sprint em que ele está. '' = automática. */
  function mudarFaixa(dados, m, faixa) {
    var r = doPO(m), k = txt(faixa);
    if (!duasFaixas(r)) return { ok: false, erro: 'As duas faixas valem a partir da ' + rotuloCurto(FAIXAS_DESDE) + ' de 2027.' };
    if (estaFechada(dados, r)) return { ok: false, erro: 'A sprint ' + rotuloCurto(r) + ' já foi fechada.' };
    if (k && !nomeDaFaixa(k)) return { ok: false, erro: 'Faixa inválida.' };
    var novo = k ? r + ':' + k : '';
    if (novo === txt(m.sprint_faixa)) return { ok: false, erro: 'O card já está assim.' };
    m.sprint_faixa = novo;
    return { ok: true, faixa: faixaDaDemanda(dados, m, r) };
  }
  /** A faixa principal da pessoa, do cadastro; sem marcação, Planejado. */
  function faixaDaPessoa(dados, nome) {
    var p = ((dados || {}).devs_perfil || {})[txt(nome)];
    return p && p.faixa === 'sustentacao' ? 'sustentacao' : 'planejado';
  }
  /** Os pontos de capacidade por trilha, para gravar a reserva ao iniciar. */
  function capacidadeDoInicio(dados, rotulo, o) {
    var c = {};
    capacidadePorTrilha(dados, rotulo, o).forEach(function (g) { c[g.k] = g.capacidade; });
    return c;
  }
  /** { pct, pontos, usado, pctUsado, estourou } — `usado` em pontos; null sem reserva gravada. */
  function reservaDaSprint(dados, rotulo, trilha, usado) {
    var a = (registroDe(dados, rotulo) || {}).abertura, rv = a && a.reserva;
    if (!duasFaixas(rotulo) || !rv) return null;
    var cap = 0, t = txt(trilha);
    Object.keys(rv.capacidade || {}).forEach(function (k) { if (!t || k === t) cap += Number(rv.capacidade[k]) || 0; });
    var pct = reservaValida(rv.pct), pontos = Math.round(cap * pct / 100), u = Number(usado) || 0;
    return { pct: pct, pontos: pontos, usado: u, pctUsado: pontos ? Math.round(u / pontos * 100) : null, estourou: u > pontos };
  }
  /** O TEMPO DE ATENDIMENTO: dias corridos do pedido (`criado_em`) até a ida para
   *  validação ou a conclusão, na mediana — um card antigo não puxa o número. */
  function tempoDeAtendimento(itens) {
    var d = (itens || []).map(function (m) {
      var de = iso(m.criado_em), ate = idaQueConta(m) || iso(m.concluido_em);
      return de && ate && ate >= de ? Math.round((Date.parse(ate) - Date.parse(de)) / 864e5) : null;
    }).filter(function (x) { return x !== null; }).sort(function (a, b) { return a - b; });
    var n = d.length, k = Math.floor(n / 2);
    return { n: n, dias: n ? (n % 2 ? d[k] : (d[k - 1] + d[k]) / 2) : null };
  }
  /** "usou 120 de 252 pts da reserva (48%)" */
  function textoDaReserva(p) {
    var v = p && p.reserva;
    if (!v) return '';
    return 'usou ' + v.usado + ' de ' + v.pontos + ' pts da reserva' + (v.pctUsado === null ? '' : ' (' + v.pctUsado + '%)') +
      (v.estourou ? ' · reserva estourada em ' + (v.usado - v.pontos) + ' pts' : '');
  }
  function contaNoPlacar(g) { return g === 'previsto' || g === 'meio'; }
  /** Os grupos que somam no placar pedido. Nas sprints de duas faixas o padrão é
   *  só o Planejado; `opts.faixa`: 'sustentacao' ou 'ambas'. */
  function somaNaFaixa(g, rotulo, opts) {
    if (!duasFaixas(rotulo)) return contaNoPlacar(g);
    var f = txt((opts || {}).faixa);
    return f === 'ambas' ? contaNoPlacar(g) : g === (f === 'sustentacao' ? 'meio' : 'previsto');
  }
  function grupoVazio() { return { total: 0, entregues: 0, pontosTotal: 0, pontosEntregues: 0, itens: [] }; }

  /** O PLACAR. */
  function placarDaSprint(dados, rotulo, etapaDe, trilha, opts) {
    var q = placarInteiro(dados, rotulo, etapaDe, trilha, opts);
    var separa = q.regraEntrega && !(opts && opts.tudo) ? separadorDaSprint(dados, q.rotulo) : null;
    if (!separa) return q;
    var p = Object.assign({}, q, { total: 0, validados: 0, aguardando: 0, pausadas: 0, emCurso: 0, saiu: 0,
      pontosTotal: 0, pontosValidados: 0, pontosAguardando: 0, pontosPausadas: 0, semPontuacao: 0,
      itens: { validados: [], aguardando: [], pausadas: [], emCurso: [], saiu: [], replanejadas: q.itens.replanejadas },
      grupos: { previsto: grupoVazio(), meio: grupoVazio(), reentrega: grupoVazio(), pausada: grupoVazio() },
      geral: { total: q.total, entregues: q.entregues, pct: q.pct, pontosTotal: q.pontosTotal, pontosEntregues: q.pontosEntregues } });
    ['validados', 'aguardando', 'pausadas', 'emCurso', 'saiu'].forEach(function (k) {
      q.itens[k].forEach(function (m) {
        var g = separa(m, k === 'pausadas'), pts = pontosDe(m), ent = k === 'validados' || k === 'aguardando';
        var x = p.grupos[g];
        x.total += 1; x.pontosTotal += pts; x.itens.push(m);
        if (ent) { x.entregues += 1; x.pontosEntregues += pts; }
        if (!somaNaFaixa(g, q.rotulo, opts)) return;
        p.itens[k].push(m); p[k] += 1; p.total += 1; p.pontosTotal += pts;
        if (!pts) p.semPontuacao += 1;
        if (k === 'validados') p.pontosValidados += pts;
        if (k === 'aguardando') p.pontosAguardando += pts;
      });
    });
    p.entregues = p.validados + p.aguardando;
    p.pontosEntregues = p.pontosValidados + p.pontosAguardando;
    p.pct = p.total ? Math.round(p.entregues / p.total * 100) : 0;
    p.pctPontos = p.pontosTotal ? Math.round(p.pontosEntregues / p.pontosTotal * 100) : null;
    if (duasFaixas(q.rotulo)) {
      p.duasFaixas = true;
      p.reserva = reservaDaSprint(dados, q.rotulo, trilha, p.grupos.meio.pontosTotal);
      p.atendimento = tempoDeAtendimento(q.itens.validados.concat(q.itens.aguardando).filter(function (m) { return separa(m, false) === 'meio'; }));
    }
    return p;
  }
  /** "previsto 9 de 60 · entraram depois 28 de 51": as duas partes da conta. */
  function textoDaConta(p) {
    if (!p || !p.grupos) return '';
    var g = p.grupos;
    if (p.duasFaixas) return 'planejado ' + g.previsto.entregues + ' de ' + g.previsto.total + ' · sustentação e por fora ' + g.meio.entregues + ' de ' + g.meio.total +
      (p.reserva ? ', ' + textoDaReserva(p) : '');
    return 'previsto ' + g.previsto.entregues + ' de ' + g.previsto.total + ' · entraram depois ' + g.meio.entregues + ' de ' + g.meio.total;
  }
  /** "Fora da conta: ..." — o que o placar deixou ao lado, em texto. */
  function textoForaDaConta(p) {
    if (!p || !p.grupos) return '';
    var g = p.grupos, l = [];
    if (g.reentrega.total) l.push('reentregas ' + g.reentrega.entregues + ' de ' + g.reentrega.total);
    if (g.pausada.total) l.push(g.pausada.total + (g.pausada.total === 1 ? ' pausada' : ' pausadas'));
    return l.length ? 'Fora da conta: ' + l.join(' · ') : '';
  }

  function placarInteiro(dados, rotulo, etapaDe, trilha, opts) {
    var r = txt(rotulo);
    if (sprintNoRegimeDeEntrega(r, (dados || {}).feriados)) {
      var fer = (dados || {}).feriados || [], fechQ = fechamentoEm(dados);
      if (opts && opts.semFoto) fechQ = semFotos(fechQ);   // a própria foto se tira pela conta viva
      var q = { rotulo: r, trilha: txt(trilha), total: 0, validados: 0, aguardando: 0, pausadas: 0, emCurso: 0, saiu: 0, replanejadas: 0, naArea: 0,
                pontosTotal: 0, pontosValidados: 0, pontosAguardando: 0,
                semPontuacao: 0, pct: 0, pctPontos: null, regraEntrega: true,
                itens: { validados: [], aguardando: [], pausadas: [], emCurso: [], saiu: [], replanejadas: [] } };
      demandasDaSprintPorEntrega(dados, r, trilha, etapaDe, fechQ).forEach(function (m) {
        var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
        var sit = situacaoComPausa(m, r, e, fer, fechQ);
        var pts = pontosDe(m);
        /* REPLANEJADA NAO CONTA NO TOTAL (13/11/2026): "do Paullymax eu
           realoquei para proxima sprint pelo fato dele estar ausente e na
           imagem esta contando". Quem o PM/PO levou para outra sprint sai da
           conta desta; fica listada como replanejada, so para leitura. */
        if (replanejadaNaSprint(dados, r, m, sit)) {
          q.replanejadas += 1; q.itens.replanejadas.push(m); return;
        }
        q.total += 1; q.pontosTotal += pts;
        if (!pts) q.semPontuacao += 1;
        if (sit === 'entregue') { q.validados += 1; q.pontosValidados += pts; q.itens.validados.push(m); }
        else if (sit === 'aguardando') { q.aguardando += 1; q.pontosAguardando += pts; q.itens.aguardando.push(m); }
        else if (sit === 'pausada') { q.pausadas += 1; q.pontosPausadas = (q.pontosPausadas || 0) + pts; q.itens.pausadas.push(m); }
        else if (sit === 'em_curso') { q.emCurso += 1; q.itens.emCurso.push(m); }
        else { q.saiu += 1; q.itens.saiu.push(m); }
      });
      /* O CUMPRIMENTO DA SPRINT (06/11/2026): "a sprint conta por itens em
         aberto x entregues. A partir do momento que a demanda está em validação
         da área ou validação PM/PO, deve contar como uma entrega da sprint."
         10 itens, 5 fechados, 3 em validação → 80%. `validados` continua sendo
         só o que o PM/PO fechou; `entregues` soma os dois. */
      q.entregues = q.validados + q.aguardando + q.pausadas;   // pausada = entregue (08/11)
      q.pontosEntregues = q.pontosValidados + q.pontosAguardando + (q.pontosPausadas || 0);   // pausada = entregue, pontos tambem (13/11)
      q.pct = q.total ? Math.round(q.entregues / q.total * 100) : 0;
      q.pctPontos = q.pontosTotal ? Math.round(q.pontosEntregues / q.pontosTotal * 100) : null;
      return q;
    }
    var lista = demandasDaSprint(dados, r, trilha);
    var p = { rotulo: r, trilha: txt(trilha), total: 0, validados: 0, aguardando: 0, emCurso: 0, saiu: 0, naArea: 0,
              pontosTotal: 0, pontosValidados: 0, pontosAguardando: 0,
              semPontuacao: 0, pct: 0, pctPontos: null,
              itens: { validados: [], aguardando: [], emCurso: [], saiu: [] } };
    lista.forEach(function (m) {
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (e === 'negada') return;          // recusada nao e compromisso da sprint
      var aquiA = doPO(m) === r;
      // Na área, ou saiu daqui devolvida pela área: fora do placar — ver `naArea`.
      if ((aquiA && naArea(e)) || (!aquiA && saiuPelaArea(m, r))) { p.naArea += 1; return; }
      var pts = pontosDe(m);
      p.total += 1;
      p.pontosTotal += pts;
      if (!pts) p.semPontuacao += 1;
      var aqui = doPO(m) === r;
      if (aqui && validadaPeloPO(e)) {
        p.validados += 1; p.pontosValidados += pts; p.itens.validados.push(m);
      } else if (aqui && (e === 'validacao' || e === 'analise_qa')) {
        p.aguardando += 1; p.pontosAguardando += pts; p.itens.aguardando.push(m);
      } else if (aqui) {
        p.emCurso += 1; p.itens.emCurso.push(m);
      } else {
        /* SAIU SEM CONCLUIR AQUI. Inclui a concluida DEPOIS de rolar: a entrega
           foi da sprint seguinte, e contá-la aqui premiaria o atraso. */
        p.saiu += 1; p.itens.saiu.push(m);
      }
    });
    p.pct = p.total ? Math.round(p.validados / p.total * 100) : 0;
    p.pctPontos = p.pontosTotal
      ? Math.round(p.pontosValidados / p.pontosTotal * 100) : null;
    return p;
  }

  /** O MESMO PLACAR, POR PESSOA — o ranking da sprint.
   *
   *  ═════════════════════════════════════════════════════════════════════════
   *  PONTO DIVIDIDO, ITEM INTEIRO — e as duas metades têm razões diferentes.
   *
   *  O PONTO mede VOLUME DE TRABALHO, e volume se reparte: 34 pontos feitos a
   *  dois são 17 para cada, e contar 34 para os dois faria a soma da coluna
   *  estourar o total da sprint. É a mesma regra de `capacidade.porDev`.
   *
   *  O ITEM NÃO SE REPARTE. "Ana validou 2,5 itens" não quer dizer nada, e
   *  arredondar cada lado é pior do que parece: MEDIDO numa sprint de 6
   *  demandas com uma de dupla, as duas metades viravam 1 e 1 e a coluna somava
   *  SETE. A precisão era falsa e o número, errado.
   *
   *  Então a demanda de dupla conta INTEIRA para cada um, e a coluna deixa de
   *  ser uma partição — é "em quantas a pessoa atuou". A tela diz isso com
   *  todas as letras, porque uma coluna que não soma o total precisa avisar.
   *
   *  ORDENA POR VALIDADOS e depois por pontos: é um ranking de entrega, e
   *  entregue é o que o PM/PO concluiu. Empate vai para o nome, para a lista
   *  não dançar a cada redesenho. */
  function rankingDaSprint(dados, rotulo, etapaDe, trilha) {
    var r = txt(rotulo);
    var acc = {};
    var pega = function (nome) {
      if (!acc[nome]) {
        acc[nome] = { nome: nome, total: 0, validados: 0, aguardando: 0, pausadas: 0,
                      emCurso: 0, saiu: 0, pontos: 0, pontosTotal: 0 };
      }
      return acc[nome];
    };
    var regraNova = sprintNoRegimeDeEntrega(r, (dados || {}).feriados);
    var ferR = (dados || {}).feriados || [], fechR = fechamentoEm(dados);
    var separa = regraNova ? separadorDaSprint(dados, r) : null;   // reentrega e pausada vao em `extra`
    (regraNova ? demandasDaSprintPorEntrega(dados, r, trilha, etapaDe) : []).forEach(function (m) {
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      var sit = situacaoComPausa(m, r, e, ferR, fechR);
      var nomes = txt(m.dev).split('/').map(function (x) { return x.trim(); }).filter(Boolean);
      if (!nomes.length) nomes = ['(sem dev)'];
      var qn = nomes.length, pts = pontosDe(m);
      nomes.forEach(function (nome) {
        var a = pega(nome);
        // Replanejada nao conta no total da pessoa (13/11/2026) — ver placarDaSprint.
        if (replanejadaNaSprint(dados, r, m, sit)) { a.replanejadas = (a.replanejadas || 0) + 1; return; }
        if (separa && !contaNoPlacar(separa(m, sit === 'pausada'))) {
          a.extra = (a.extra || 0) + 1;
          if (sit === 'entregue' || sit === 'aguardando') a.extraEntregues = (a.extraEntregues || 0) + 1;
          return;
        }
        a.total += 1; a.pontosTotal += pts / qn;
        if (separa && duasFaixas(r)) {
          // Os totais da pessoa são das duas faixas; `faixas` diz quanto é de cada uma.
          var fa = (a.faixas = a.faixas || { planejado: { total: 0, entregues: 0, pontosTotal: 0 }, sustentacao: { total: 0, entregues: 0, pontosTotal: 0 } })[
            separa(m, false) === 'previsto' ? 'planejado' : 'sustentacao'];
          fa.total += 1; fa.pontosTotal += pts / qn;
          if (sit === 'entregue' || sit === 'aguardando') fa.entregues += 1;
        }
        if (sit === 'entregue') { a.validados += 1; a.pontos += pts / qn; a.pontosEnt = (a.pontosEnt || 0) + pts / qn; }
        else if (sit === 'aguardando') { a.aguardando += 1; a.pontosEnt = (a.pontosEnt || 0) + pts / qn; }
        else if (sit === 'pausada') { a.pausadas += 1; a.pontosEnt = (a.pontosEnt || 0) + pts / qn; }   // pausada = entregue, pontos tambem (13/11)
        else if (sit === 'em_curso') a.emCurso += 1;
        else a.saiu += 1;
        if (qn > 1) a.dupla = true;
      });
    });
    // Sprint anterior à regra: a conta antiga, pela sprint marcada.
    (regraNova ? [] : demandasDaSprint(dados, r, trilha)).forEach(function (m) {
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      if (e === 'negada') return;
      if ((doPO(m) === r && naArea(e)) || (doPO(m) !== r && saiuPelaArea(m, r))) return;   // ver `naArea`
      var nomes = txt(m.dev).split('/').map(function (x) { return x.trim(); }).filter(Boolean);
      if (!nomes.length) nomes = ['(sem dev)'];
      var q = nomes.length;
      var pts = pontosDe(m);
      var aqui = doPO(m) === r;
      nomes.forEach(function (nome) {
        var a = pega(nome);
        a.total += 1;                      // item inteiro — ver o cabeçalho
        a.pontosTotal += pts / q;          // ponto repartido
        if (aqui && validadaPeloPO(e)) { a.validados += 1; a.pontos += pts / q; }
        else if (aqui && (e === 'validacao' || e === 'analise_qa')) a.aguardando += 1;
        else if (aqui) a.emCurso += 1;
        else a.saiu += 1;
        if (q > 1) a.dupla = true;         // a tela avisa por que a coluna não soma
      });
    });
    /* REGRA DE 06/11/2026 tambem por pessoa: na sprint pela regra nova, em
       validacao (area ou PM/PO) conta como entrega, entao o % e a ordem saem de
       fechadas + em validacao. Pontos continuam so do que o PM/PO fechou. */
    return Object.keys(acc).map(function (n) {
      var a = acc[n];
      var ent = regraNova ? a.validados + a.aguardando + (a.pausadas || 0) : a.validados;   // pausada = entregue (08/11)
      var o = { nome: a.nome, total: a.total, validados: a.validados,
               aguardando: a.aguardando, pausadas: a.pausadas || 0, emCurso: a.emCurso,
               saiu: a.saiu, replanejadas: a.replanejadas || 0, pontos: Math.round(a.pontos),
               pontosEntregues: Math.round(regraNova ? (a.pontosEnt || 0) : a.pontos),
               pontosTotal: Math.round(a.pontosTotal), dupla: !!a.dupla,
               pct: a.total ? Math.round(ent / a.total * 100) : 0 };
      if (regraNova) o.entregues = ent;
      if (a.faixas) {
        ['planejado', 'sustentacao'].forEach(function (k) { a.faixas[k].pontosTotal = Math.round(a.faixas[k].pontosTotal); });
        o.faixas = a.faixas; o.faixaPrincipal = faixaDaPessoa(dados, a.nome);
      }
      if (a.extra) { o.extra = a.extra; o.extraEntregues = a.extraEntregues || 0; }
      return o;
    }).sort(function (x, y) {
      return (y.entregues || y.validados) - (x.entregues || x.validados) ||
             y.validados - x.validados || y.pontos - x.pontos ||
             x.nome.localeCompare(y.nome, 'pt-BR');
    });
  }

  /** FORA DA CONTA DA PRÓPRIA SPRINT: 'reentrega', 'pausada' ou '' (conta). É o
   *  que o card diz para o quadro e o placar não parecerem divergentes. */
  function foraDaConta(dados, m, etapa) {
    var r = doPO(m), separa = r ? separadorDaSprint(dados, r) : null;
    if (!separa || !contaNaSprint(m, r)) return '';
    var sit = situacaoComPausa(m, r, etapa, (dados || {}).feriados || [], fechamentoEm(dados));
    if (!sit) return '';
    var g = separa(m, sit === 'pausada');
    return contaNoPlacar(g) ? '' : g;
  }

  /** A CONTA DE UMA PESSOA NA SPRINT (29/12/2026): "todos dados devem bater,
   *  inclusive da sprint". O Início e o Meu trabalho contavam em andamento,
   *  planejado e pontos cada um com o seu recorte. Aqui os itens saem do
   *  `placarDaSprint` e os pontos do `rankingDaSprint`, os mesmos da tela da
   *  Sprint e da TV: total = entregues + andamento + planejado + outras.
   *
   *  `ehDele(m)` diz se a demanda é da pessoa (ausente = o time todo). O que é
   *  dela e não soma vem em `fora`, por etapa e por motivo, para a tela mostrar
   *  ao lado: sem sprint, em outra sprint, reentrega e pausada. */
  function resumoDaPessoa(dados, rotulo, ehDele, etapaDe) {
    var r = txt(rotulo), meu = ehDele || function () { return true; };
    var et = function (m) { return etapaDe ? etapaDe(m) : txt(m.status_planejamento); };
    var GRUPO = { em_andamento: 'andamento', planejado: 'planejado', levantar_req: 'planejado',
                  analise_qa: 'validacao', validacao_area: 'validacao', validacao: 'validacao' };
    var vazio = function () { return { semSprint: [], outraSprint: [], reentrega: [], pausada: [] }; };
    var o = { rotulo: r, total: 0, entregues: 0, aprovadas: 0, semPontuar: 0, pontosTotal: 0, pontosEntregues: 0, pontosAprovados: 0,
              itens: { aprovadas: [], validacao: [], pausadas: [], andamento: [], planejado: [], outras: [] },
              fora: { andamento: vazio(), planejado: vazio(), validacao: vazio() } };
    if (!rotuloValido(r)) return o;
    var p = placarDaSprint(dados, r, etapaDe, '', { faixa: 'ambas' }), naConta = {};   // o trabalho da pessoa é das duas faixas
    var poe = function (k) { return function (m) {
      if (!meu(m)) return;
      var g = k || GRUPO[et(m)];
      o.itens[g === 'andamento' || g === 'planejado' || k ? g : 'outras'].push(m);
      naConta[m.id] = true; o.total += 1;
      if (!pontosDe(m) && !ehEpico(m)) o.semPontuar += 1;
    }; };
    p.itens.validados.forEach(poe('aprovadas'));
    p.itens.aguardando.forEach(poe('validacao'));
    (p.itens.pausadas || []).forEach(poe('pausadas'));   // só nas sprints antes da regra do previsto
    p.itens.emCurso.concat(p.itens.saiu).forEach(poe(''));
    o.aprovadas = o.itens.aprovadas.length;
    o.entregues = o.aprovadas + (p.regraEntrega ? o.itens.validacao.length + o.itens.pausadas.length : 0);
    rankingDaSprint(dados, r, etapaDe).forEach(function (x) {
      if (ehDele && !meu({ dev: x.nome })) return;
      o.pontosTotal += x.pontosTotal; o.pontosEntregues += x.pontosEntregues; o.pontosAprovados += x.pontos;
    });
    ((dados || {}).melhorias || []).forEach(function (m) {
      if (!m || m.oculto || m.mesclado_em || naConta[m.id]) return;
      var f = o.fora[GRUPO[et(m)]];
      if (!f || !meu(m)) return;
      var s = doPO(m);
      if (!s) f.semSprint.push(m);
      else if (s !== r) f.outraSprint.push(m);
      else f[foraDaConta(dados, m, et(m)) === 'pausada' ? 'pausada' : 'reentrega'].push(m);
    });
    return o;
  }

  /* ═══ O QUE ESTÁ EM RISCO DE NÃO ENTREGAR ══════════════════════════════════
   *
   * "Deixar um campo para visualizarem todas as demandas da sprint, assim
   *  poderão acompanhar as que têm risco de não serem entregues."
   *
   * Os sinais são FATOS DO CARD, e não um palpite ponderado. Uma nota de risco
   * de 0 a 100 parece mais sofisticada e é pior: ninguém sabe o que fazer com
   * "risco 62". Cada sinal aqui nomeia o que está errado, que é o que permite
   * agir — e um card pode acender por mais de um.
   *
   * ORDEM: o que já estourou vem antes do que vai estourar.                 */
  function riscosDaDemanda(m, rotulo, hoje, prazoApi) {
    var fora = [];
    var dia = iso(hoje) || new Date().toISOString().slice(0, 10);
    var P = prazoApi || raiz.PRAZO;

    if (txt((m || {}).pausado_em)) {
      fora.push({ chave: 'pausada', texto: 'Pausada' });
    }
    if (P && typeof P.estaAtrasada === 'function' &&
        P.estaAtrasada(m, txt((m || {}).status_planejamento), dia)) {
      var d = (typeof P.diasDeAtraso === 'function')
        ? P.diasDeAtraso(m, txt(m.status_planejamento), dia) : null;
      fora.push({ chave: 'vencida', texto: 'Prazo vencido' + (d ? ' há ' + d + 'd' : '') });
    }
    /* JÁ ROLOU ANTES. É o sinal mais forte que existe aqui: a demanda que
       atravessou uma sprint sem entregar costuma atravessar a seguinte, e esse
       é justamente o padrão que o fechamento com motivo existe para expor. */
    var n = pulos(m);
    if (n) {
      fora.push({ chave: 'rolou', texto: 'Já rolou ' + n + (n > 1 ? ' sprints' : ' sprint') });
    }
    /* A ÁREA ESTOUROU O PRAZO DELA. Não é risco do dev — é bola parada do
       outro lado, e quem olha a sprint precisa saber a quem cobrar. */
    if (P && typeof P.areaVenceu === 'function' && P.areaVenceu(m, dia)) {
      fora.push({ chave: 'area', texto: 'Parada na área além do prazo' });
    }
    /* NÃO COMEÇOU. Só conta depois que a sprint começou — antes disso "não
       começou" é o estado normal de tudo. */
    var e = txt((m || {}).status_planejamento);
    if (e === 'backlog' || e === 'planning' || e === 'levantar_req' || e === 'planejado') {
      fora.push({ chave: 'nao_comecou', texto: 'Ainda não começou' });
    }
    if (!pontosDe(m)) {
      fora.push({ chave: 'sem_pontos', texto: 'Sem pontuação' });
    }
    return fora;
  }

  /** As demandas da sprint com os riscos de cada uma, as de risco primeiro. */
  function acompanhamentoDaSprint(dados, rotulo, etapaDe, hoje, prazoApi, trilha) {
    var r = txt(rotulo);
    return demandasDaSprint(dados, r, trilha).map(function (m) {
      var e = etapaDe ? etapaDe(m) : txt(m.status_planejamento);
      var aqui = doPO(m) === r;
      var situacao = (aqui && naArea(e)) || (!aqui && saiuPelaArea(m, r)) ? 'na_area'
        : !aqui ? 'saiu'
        : validadaPeloPO(e) ? 'validado'
        : (e === 'validacao' || e === 'analise_qa') ? 'aguardando'
        : e === 'negada' ? 'negada' : 'em_curso';
      /* QUEM JÁ ENTREGOU NÃO TEM RISCO DE NÃO ENTREGAR. Acender "prazo
         vencido" num card concluído é ruído sobre fato consumado — e ruído
         numa lista de risco ensina a ignorar a lista. */
      var riscos = (situacao === 'validado' || situacao === 'negada' || situacao === 'na_area')
        ? [] : riscosDaDemanda(m, r, hoje, prazoApi);
      return { m: m, situacao: situacao, riscos: riscos, pontos: pontosDe(m),
               prioritaria: aqui && ehPrioritariaDaSprint(m, r) };
    }).sort(function (a, b) {
      // a vencida puxada no início vem primeiro: foi o que o PM/PO priorizou
      if (a.prioritaria !== b.prioritaria) return a.prioritaria ? -1 : 1;
      if (a.riscos.length !== b.riscos.length) return b.riscos.length - a.riscos.length;
      var ordem = { em_curso: 0, aguardando: 1, na_area: 2, saiu: 3, validado: 4, negada: 5 };
      if (ordem[a.situacao] !== ordem[b.situacao]) return ordem[a.situacao] - ordem[b.situacao];
      return b.pontos - a.pontos;
    });
  }

  /* ═══ OS ATOS ══════════════════════════════════════════════════════════════
   *
   * Devolvem `{ ok, erro }` e MEXEM NA DEMANDA só quando `ok`. O formato é o
   * mesmo do `pausa.js` porque as duas telas que chamam os dois já sabem lê-lo.
   */

  /** AS SPRINTS FECHADAS que o chamador conhece.
   *
   *  `opts` aceita `{ fechadas: ['S1-11-2026', …] }` OU os dados inteiros em
   *  `{ dados }` — as duas telas têm uma coisa ou a outra à mão, e obrigar a
   *  converter antes de chamar seria convidar a conversão a ser esquecida
   *  justamente na chamada que precisa da trava.
   *
   *  AUSENTE SIGNIFICA "NÃO SEI", e não "nenhuma". A trava de verdade é do
   *  Worker; aqui ela é a cortesia de não deixar a pessoa tentar. */
  function fechadasDe(opts) {
    var o = opts || {};
    if (Array.isArray(o.fechadas)) return o.fechadas.map(txt);
    if (o.dados) return rotulosFechados(o.dados);
    return [];
  }

  /* PRESA NA SPRINT FECHADA (14/12/2026). A saída de sprint fechada era proibida
     sem exceção, para o número apresentado não mudar por subtração. Com a FOTO
     do fechamento o número não depende mais de quem está marcado lá: a demanda
     FORA da foto (a AX-895, negada no fechamento e reativada depois ainda
     marcada na S2-12) pode sair sem mexer em nada. Na foto, ou sprint fechada
     sem foto, continua presa. Sem `opts.dados` não há foto para ler: presa. */
  function presaNaFechada(m, opts) {
    var r = doPO(m);
    if (!r || fechadasDe(opts).indexOf(r) < 0) return false;
    var dados = (opts || {}).dados;
    if (!dados) return true;
    var f = fotoDe(fechamentoEm(dados), r);
    return !f || !!f[m.id];
  }

  /* ═══ A ENTREGA DA SPRINT ══════════════════════════════════════════════════
   *
   * "Quando repassar as tasks para sprint a data de entrega deverá ser
   *  preenchida para todos os itens, sempre para a próxima segunda — nesse caso
   *  da sprint S1-11 (09/11/2026)."
   *
   * A sprint vai de segunda a sexta e entrega ao usuário na SEGUNDA SEGUINTE —
   * o avesso exato de `sprintDaEntrega`. Segunda feriado empurra para o próximo
   * dia útil: entregar num feriado é data que ninguém cumpre.               */
  function entregaDaSprint(rotulo, feriados) {
    var faixa = faixaDaSprint(rotulo, feriados);
    if (!faixa) return '';
    var fer = {};
    (feriados || []).forEach(function (f) {
      fer[iso(f && typeof f === 'object' ? f.data : f)] = true;
    });
    var d = new Date(segundaDaSemana(faixa.de) + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 7);
    for (var i = 0; i < 10; i++) {
      var dia = d.toISOString().slice(0, 10);
      var dow = d.getUTCDay();
      if (dow !== 0 && dow !== 6 && !fer[dia]) return dia;
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return '';
  }

  function feriadosDe(opts) {
    var o = opts || {};
    if (Array.isArray(o.feriados)) return o.feriados;
    return (o.dados && Array.isArray(o.dados.feriados)) ? o.dados.feriados : [];
  }

  /* O DONO DA SPRINT (02/11/2026) — espelho de `ehDonoDaSprint` do Worker.
   * "Somente eu consigo marcar a sprint que a demanda fará parte." Por CONTA,
   * e não pelo papel admin, que é de oito pessoas: quem tem a marca ÁREA DE
   * PRODUTO (`area_produto`, que vem no login e no quem-sou). `eu` ausente é a
   * senha administrativa compartilhada. A trava de verdade é do servidor; aqui
   * é a cortesia de não oferecer o gesto a quem não pode.
   * 11/11/2026: era uma lista fixa de logins; agora a área de produto se
   * resolve em Usuários, sem mexer no código. */
  function ehDonoDaSprint(eu) {
    if (!eu) return true;
    if (txt(eu.papel) !== 'admin') return false;
    return !!eu.area_produto;
  }

  /* O RESPONSÁVEL É DO PRODUTO (30/12/2026): "para alterar para outro dev e
   * sprint dependem do produto". Espelho de `trocaDeResponsavel` do Worker, que
   * é quem garante. Passa sem o produto só pegar para si o que não tem dono. */
  var SO_PRODUTO_TROCA_DEV = 'Só o time de produto troca o responsável de uma demanda. Peça ao PM/PO.';
  function chaveDoResponsavel(dev) {
    return String(dev || '').split(/[\/,;]/).map(function (x) {
      return x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    }).filter(Boolean).sort().join('|');
  }
  function trocaDeResponsavel(antes, depois, produto, meus) {
    var de = chaveDoResponsavel(antes), para = chaveDoResponsavel(depois);
    if (produto || de === para) return false;
    if (de) return true;
    return !!meus && meus.map(chaveDoResponsavel).indexOf(para) < 0;
  }

  /** O PM/PO REPASSA a demanda para uma sprint. */
  function repassar(m, sprint, quem, hoje, opts) {
    if (!m) return { ok: false, erro: 'Demanda não encontrada.' };
    var s = txt(sprint);
    if (!rotuloValido(s)) {
      return { ok: false, erro: 'Sprint inválida ("' + s + '"). O formato é S1-11-2026.' };
    }
    /* JA ENTREGUE FICA NA SPRINT DA ENTREGA (10/12/2026) — ver `sprintDaEntregaFeita`.
       O pedido de uma sprint posterior vira a sprint da ida para validacao. */
    var pedida = s, ent = sprintDaEntregaFeita(m, feriadosDe(opts), opts && opts.dados ? fechamentoEm(opts.dados) : null);
    if (ent && chaveOrdem(s) > chaveOrdem(ent)) s = ent;
    if (doPO(m) === s) {
      return { ok: false, erro: s !== pedida
        ? 'Esta demanda já foi para validação em ' + rotuloCurto(s) + ' e já está nessa sprint: entrega conta na sprint em que saiu da mão do dev.'
        : 'Esta demanda já está na sprint ' + s + '.' };
    }
    /* NEM ENTRA NEM SAI DE SPRINT FECHADA — os dois lados do movimento.
       Checar só o destino deixaria a demanda ESCAPAR de uma sprint fechada, e
       o número que foi apresentado mudaria por subtração em vez de soma. */
    var fech = fechadasDe(opts);
    // A sprint da entrega entra mesmo fechada: a demanda ja contava la, o numero nao muda.
    if (fech.indexOf(s) >= 0 && s !== ent) {
      return { ok: false, erro: 'A sprint ' + rotuloCurto(s) + ' está fechada. ' +
                                'Escolha uma sprint aberta.' };
    }
    if (presaNaFechada(m, opts)) {
      return { ok: false, erro: 'Esta demanda está em ' + rotuloCurto(doPO(m)) +
                                ', que já foi fechada — ela não sai mais de lá.' };
    }
    var h = historico(m).slice();
    var entrada = { sprint: s, em: iso(hoje), por: txt(quem) };
    if (s !== pedida) { entrada.pedida = pedida; entrada.motivo = 'Já entregue: fica na sprint da ida para validação'; }
    if (fech.indexOf(s) >= 0) {
      entrada.motivo = 'Já entregue: fechada fora do prazo da ' + rotuloCurto(s);
      m.fechado_fora_do_prazo = { sprint: s, em: iso(hoje), por: txt(quem), pedida: pedida };
    }
    h.push(entrada);
    m.sprint_po = s;
    m.sprint_po_em = iso(hoje);
    m.sprint_po_por = txt(quem);
    m.sprint_po_historico = h;
    if (s !== pedida) return { ok: true, ancorada: true, pedida: pedida, entrouAtrasada: false, pulos: pulos(m) };
    // A entrega ao usuário vai para a segunda depois da sprint — ver `entregaDaSprint`.
    var entU = entregaDaSprint(s, feriadosDe(opts));
    if (entU) m.entrega_usuario = entU;
    return { ok: true, entrouAtrasada: pulos(m) > 0, pulos: pulos(m), entrega: entU };
  }

  /** O PM/PO TIRA a demanda da sprint — ela volta para o backlog.
   *
   *  O HISTÓRICO NÃO É APAGADO. Tirar da sprint não desfaz as sprints em que ela
   *  esteve, e apagar faria uma demanda que rolou três semanas voltar a parecer
   *  nova na próxima vez que entrasse. É o mesmo cuidado do `pausa_historico`. */
  function retirar(m, quem, hoje, opts) {
    if (!m) return { ok: false, erro: 'Demanda não encontrada.' };
    if (foraDaSprint(m)) {
      return { ok: false, erro: 'Esta demanda já está fora da sprint.' };
    }
    if (presaNaFechada(m, opts)) {
      return { ok: false, erro: 'Esta demanda está em ' + rotuloCurto(doPO(m)) +
                                ', que já foi fechada — ela não sai mais de lá.' };
    }
    m.sprint_po = '';
    m.sprint_po_em = iso(hoje);
    m.sprint_po_por = txt(quem);
    return { ok: true };
  }

  /* ═══ O QUE O DEV ABRE ═════════════════════════════════════════════════════
   *
   * "Toda task aberta pelo dev deverá cair em backlog fora da sprint."
   *
   * `backlog` E SEM `inicio` — e a segunda metade é a que não é óbvia.
   *
   * `etapa-demanda.js` tem esta regra: "ainda em backlog COM DATA DE INÍCIO, a
   * data decide: início no passado é trabalho começado". Uma task nascida em
   * `backlog` com `inicio` de hoje sai de `gravada()` como `em_andamento` — ela
   * pularia o backlog no mesmo instante em que fosse criada, sem ninguém mexer,
   * e a regra inteira viraria letra morta. MEDIDO contra `ETAPA.gravada` antes
   * de escrever isto, e há invariante fixando o comportamento.
   *
   * É UMA FUNÇÃO e não um objeto literal copiado na tela: nasce em dois lugares
   * (o formulário do painel do dev e o endpoint), e dois literais divergem no dia
   * em que um ganhar campo que o outro não tem.
   */
  function nasceForaDaSprint(d) {
    var o = d || {};
    o.status = 'recebida';
    o.status_planejamento = 'backlog';
    o.sprint_po = '';
    o.sprint_po_historico = [];
    /* SEM DATA DE INÍCIO — ver acima. E sem `sprint` derivada: o gantt a calcula
       de `inicio`/`entrega`, e com os dois vazios ela sai vazia de qualquer
       forma; zerar aqui é dizer isso em voz alta para quem ler o registro. */
    o.inicio = '';
    o.sprint = '';
    return o;
  }

  /* ═══ OS ESPELHOS DAS TRAVAS DO SERVIDOR ═══════════════════════════════════
   *
   * O Worker não carrega este arquivo (ele não importa nada — ver o cabeçalho
   * dele), então a regra está escrita duas vezes de propósito. Estas funções são
   * a cópia desta ponta, e há invariante rodando as duas lado a lado, caso a
   * caso, para a divergência aparecer no teste e não em produção.
   */

  /** O dev tentando pôr a própria demanda numa sprint. */
  function repassandoSemSerPO(papel, antes, depois) {
    if (podeRepassar(papel)) return false;
    return txt(antes) !== txt(depois);
  }

  /** Task nascendo dentro da sprint pela mão de quem não é PM/PO. */
  function nascendoNaSprint(papel, d) {
    if (podeRepassar(papel)) return false;
    return doPO(d) !== '';
  }

  /* ═══ A LINHA DAS SPRINTS (PRD RF-30) ═════════════════════════════════════
   * As 2 anteriores, a de hoje e as 5 seguintes, na ordem do calendário, com a
   * situação (fechada, em curso, montando), quantas demandas e pontos tem e o
   * cumprimento — tudo pelo PLACAR (`placarDaSprint`), para a linha nunca
   * dizer um número diferente do que a sprint mostra ao ser aberta. A `etapaDe`
   * é injetada, como no placar. */
  function linhaDasSprints(dados, hoje, feriados, etapaDe, opts) {
    var o = opts || {}, antes = o.antes == null ? 2 : o.antes, depois = o.depois == null ? 5 : o.depois;
    var agora = sprintCorrente(hoje, feriados);
    if (!agora) return [];
    var rot = [agora], r = agora, k;
    for (k = 0; k < antes; k++) { r = sprintAnterior(r, feriados); if (!r) break; rot.unshift(r); }
    r = agora;
    for (k = 0; k < depois; k++) { r = sprintSeguinte(r, feriados); if (!r) break; rot.push(r); }
    return rot.map(function (s) {
      var f = faixaDaSprint(s, feriados) || {}, p = placarDaSprint(dados, s, etapaDe, o.trilha || ''), g = p.duasFaixas ? p.grupos : null;
      return { rotulo: s, de: f.de || '', ate: f.ate || '', agora: s === agora, passada: !!f.ate && f.ate < iso(hoje),
               situacao: situacaoDaSprint(dados, s), demandas: g ? g.previsto.total + g.meio.total : p.total,
               pontos: g ? g.previsto.pontosTotal + g.meio.pontosTotal : p.pontosTotal, pct: p.pct };
    });
  }

  var api = {
    linhaDasSprints: linhaDasSprints,
    FAIXAS_DESDE: FAIXAS_DESDE, FAIXAS: FAIXAS, RESERVA_PADRAO: RESERVA_PADRAO, duasFaixas: duasFaixas, nomeDaFaixa: nomeDaFaixa,
    faixaDaDemanda: faixaDaDemanda, faixaEscolhida: faixaEscolhida, mudarFaixa: mudarFaixa, faixaDaPessoa: faixaDaPessoa,
    capacidadeDoInicio: capacidadeDoInicio, reservaDaSprint: reservaDaSprint, textoDaReserva: textoDaReserva,
    TRILHAS: TRILHAS,
    CORES_SPRINT: CORES_SPRINT,
    corDaSprint: corDaSprint,
    estiloSprint: estiloSprint,
    naVitrine: naVitrine,
    dispensaDev: dispensaDev,
    pontosDe: pontosDe,
    PONTOS_POR_DEV: PONTOS_POR_DEV,
    capacidadeDaSprint: capacidadeDaSprint,
    capacidadePorTrilha: capacidadePorTrilha,
    sprintSeguinte: sprintSeguinte,
    sprintDaEntrega: sprintDaEntrega,
    entregaDaSprint: entregaDaSprint,
    backlogDaSprint: backlogDaSprint,
    trilhaDe: trilhaDe,
    daTrilha: daTrilha,
    vencidasParaPriorizar: vencidasParaPriorizar,
    pausadasParaTransbordar: pausadasParaTransbordar,
    ehPrioritariaDaSprint: ehPrioritariaDaSprint,
    ROTULO: ROTULO,
    rotuloValido: rotuloValido,
    rotuloCurto: rotuloCurto,
    segundaDaSemana: segundaDaSemana,
    diasUteisDoMes: diasUteisDoMes,
    sprintsDoMes: sprintsDoMes,
    rotuloDeData: rotuloDeData,
    faixaDaSprint: faixaDaSprint,
    sprintAnterior: sprintAnterior,
    sprintCorrente: sprintCorrente,
    janelaDoDev: janelaDoDev,
    doPO: doPO,
    foraDaSprint: foraDaSprint,
    naSprint: naSprint,
    daSprint: daSprint,
    historico: historico,
    entradas: entradas,
    pulos: pulos,
    entrouAtrasada: entrouAtrasada,
    sprintDeOrigem: sprintDeOrigem,
    sprintsPuladas: sprintsPuladas,
    sprintDeOnde: sprintDeOnde,
    veioDaPassada: veioDaPassada,
    tagPulo: tagPulo,
    badge: badge,
    MIN_MOTIVO_CARRY: MIN_MOTIVO_CARRY,
    registros: registros,
    registroDe: registroDe,
    fechamentos: fechamentos,
    fechamentoDe: fechamentoDe,
    estaFechada: estaFechada,
    estaIniciada: estaIniciada,
    situacaoDaSprint: situacaoDaSprint,
    iniciar: iniciar,
    escondidaDoTime: escondidaDoTime,
    naPoolDoTime: naPoolDoTime,
    rotulosFechados: rotulosFechados,
    sprintVencida: sprintVencida,
    viradaDoDia: viradaDoDia,
    pendentesDeFechamento: pendentesDeFechamento,
    balancoDaSprint: balancoDaSprint,
    esteveNaSprint: esteveNaSprint,
    demandasDaSprint: demandasDaSprint,
    placarDaSprint: placarDaSprint,
    aberturaDe: aberturaDe, separadorDaSprint: separadorDaSprint, textoForaDaConta: textoForaDaConta, textoDaConta: textoDaConta, contaNoPlacar: contaNoPlacar,
    REGRA_ENTREGA_DESDE: REGRA_ENTREGA_DESDE,
    primeiraIdaValidacao: primeiraIdaValidacao, idaQueConta: idaQueConta,
    sprintDaIdaValidacao: sprintDaIdaValidacao, fechamentoEm: fechamentoEm, sprintsAnteriores: sprintsAnteriores,
    fotoDoFechamento: fotoDoFechamento, congeladaNoFechamento: congeladaNoFechamento,
    reabertaDe: reabertaDe, placarForaDoPrazo: placarForaDoPrazo,
    sprintNoRegimeDeEntrega: sprintNoRegimeDeEntrega,
    situacaoNaSprint: situacaoNaSprint, sprintDaEntregaFeita: sprintDaEntregaFeita, concluidaForaDoPrazo: concluidaForaDoPrazo, ondeConta: ondeConta,
    situacaoComPausa: situacaoComPausa,
    demandasDaSprintPorEntrega: demandasDaSprintPorEntrega,
    situacaoNoAcompanhamento: situacaoNoAcompanhamento,
    demandasDoAcompanhamento: demandasDoAcompanhamento,
    naArea: naArea,
    saiuPelaArea: saiuPelaArea,
    rankingDaSprint: rankingDaSprint,
    foraDaConta: foraDaConta, resumoDaPessoa: resumoDaPessoa,
    riscosDaDemanda: riscosDaDemanda,
    acompanhamentoDaSprint: acompanhamentoDaSprint,
    problemaNoMotivoCarry: problemaNoMotivoCarry,
    fechar: fechar,
    TRAVA_DESDE: TRAVA_DESDE,
    TIPOS_LIVRES: TIPOS_LIVRES,
    ETAPA_TRAVADA: ETAPA_TRAVADA,
    ETAPAS_POS_PLANNING: ETAPAS_POS_PLANNING,
    posPlanning: posPlanning,
    tipoLivre: tipoLivre,
    TEMAS_SEM_SPRINT: TEMAS_SEM_SPRINT,
    PROJETOS_SEM_SPRINT: PROJETOS_SEM_SPRINT,
    SEM_SPRINT_DESDE: SEM_SPRINT_DESDE,
    livreDeSprint: livreDeSprint,
    ehEpico: ehEpico,
    contaNaSprint: contaNaSprint,
    travaDeAlocacao: travaDeAlocacao,
    proximasSprints: proximasSprints,
    podeRepassar: podeRepassar,
    ehDonoDaSprint: ehDonoDaSprint,
    trocaDeResponsavel: trocaDeResponsavel,
    SO_PRODUTO_TROCA_DEV: SO_PRODUTO_TROCA_DEV,
    repassar: repassar,
    retirar: retirar,
    nasceForaDaSprint: nasceForaDaSprint,
    repassandoSemSerPO: repassandoSemSerPO,
    nascendoNaSprint: nascendoNaSprint,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.SPRINTPO = api;
}(typeof globalThis !== 'undefined' ? globalThis : this));
