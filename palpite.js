const listaPartidas = document.getElementById("listaPartidasPalpite");
const avisoPalpite = document.getElementById("avisoPalpite");
const rankingPalpite = document.getElementById("rankingPalpite");
const rankingVazio = document.getElementById("rankingVazio");
const meusPontos = document.getElementById("meusPontos");
const meusAcertos = document.getElementById("meusAcertos");
const partidasDisponiveis = document.getElementById("partidasDisponiveis");
const entrarPalpite = document.getElementById("entrarPalpite");

let campeonatosPalpite = [];
let palpitesPalpite = new Map();
let rankingAtual = [];
let usuarioAtual = null;
let tokenAtualizacao = 0;
let recebeuDados = false;

function chavePalpite(championshipId, gameId) {
  return String(championshipId) + ":" + String(gameId);
}

function jogoConcluidoPalpite(jogo) {
  const temPlacar = (valor) => valor !== null && valor !== "" &&
    Number.isFinite(Number(valor)) && Number(valor) >= 0;
  return temPlacar(jogo.placarA) && temPlacar(jogo.placarB);
}

function resultadoPalpite(jogo) {
  if (!jogoConcluidoPalpite(jogo)) return null;
  const placarA = Number(jogo.placarA);
  const placarB = Number(jogo.placarB);
  if (placarA === placarB) return "draw";
  return placarA > placarB ? "team_a" : "team_b";
}

function obterPartidas() {
  const partidas = [];
  campeonatosPalpite.forEach((campeonato) => {
    if (!Array.isArray(campeonato.fases)) return;
    campeonato.fases.forEach((fase) => {
      const adicionarJogo = (jogo, grupo) => {
        if (!jogo || !jogo.id || jogo.folga ||
            typeof jogo.equipeA !== "string" || !jogo.equipeA ||
            typeof jogo.equipeB !== "string" || !jogo.equipeB) return;
        partidas.push({
          campeonatoId: campeonato.id,
          campeonatoNome: campeonato.nome,
          faseNome: grupo || fase.nome || "Partida",
          jogo
        });
      };
      if (Array.isArray(fase.grupos)) {
        fase.grupos.forEach((grupo) => {
          if (!Array.isArray(grupo.jogos)) return;
          grupo.jogos.forEach((jogo) => adicionarJogo(jogo, grupo.nome || fase.nome));
        });
      } else if (Array.isArray(fase.jogos)) {
        fase.jogos.forEach((jogo) => adicionarJogo(jogo, fase.nome));
      }
    });
  });
  return partidas;
}

function criarBotaoPalpite(label, valor, selecao, bloqueado, aoSelecionar) {
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "palpite-escolha" + (selecao === valor ? " selecionada" : "");
  botao.textContent = label;
  botao.disabled = bloqueado;
  botao.setAttribute("aria-pressed", String(selecao === valor));
  botao.addEventListener("click", aoSelecionar);
  return botao;
}

function criarCartaoPartida(item) {
  const { campeonatoId, campeonatoNome, faseNome, jogo } = item;
  const key = chavePalpite(campeonatoId, jogo.id);
  const palpiteSalvo = palpitesPalpite.get(key);
  const resultado = resultadoPalpite(jogo);
  const concluido = resultado !== null;
  const article = document.createElement("article");
  article.className = "palpite-partida" + (concluido ? " partida-concluida" : "");

  const informacoes = document.createElement("div");
  informacoes.className = "palpite-partida-info";
  const campeonato = document.createElement("span");
  campeonato.className = "etiqueta";
  campeonato.textContent = campeonatoNome + " • " + faseNome;
  const titulo = document.createElement("h3");
  titulo.textContent = "Partida " + (jogo.rodada || "");
  const resultadoAtual = document.createElement("p");
  resultadoAtual.className = "palpite-resultado-atual";
  resultadoAtual.textContent = concluido
    ? "Resultado: " + jogo.placarA + " – " + jogo.placarB
    : "Placar ainda não lançado";
  informacoes.append(campeonato, titulo, resultadoAtual);

  const times = document.createElement("div");
  times.className = "palpite-times";
  const equipeA = document.createElement("strong");
  equipeA.textContent = jogo.equipeA;
  const versus = document.createElement("span");
  versus.textContent = "×";
  const equipeB = document.createElement("strong");
  equipeB.textContent = jogo.equipeB;
  times.append(equipeA, versus, equipeB);

  const controles = document.createElement("div");
  controles.className = "palpite-controles";
  const podePalpitar = Boolean(usuarioAtual) && !concluido;
  const empate = criarBotaoPalpite(
    "Empate", "draw", palpiteSalvo, !podePalpitar, () => selecionarPalpite("draw")
  );
  const opcaoA = criarBotaoPalpite(
    jogo.equipeA, "team_a", palpiteSalvo, !podePalpitar, () => selecionarPalpite("team_a")
  );
  const opcaoB = criarBotaoPalpite(
    jogo.equipeB, "team_b", palpiteSalvo, !podePalpitar, () => selecionarPalpite("team_b")
  );
  controles.append(opcaoA, empate, opcaoB);

  const acao = document.createElement("div");
  acao.className = "palpite-acao";
  const estado = document.createElement("p");
  estado.className = "palpite-estado";
  estado.setAttribute("role", "status");
  if (!usuarioAtual) {
    estado.textContent = "Entre na sua conta para participar.";
  } else if (concluido) {
    estado.textContent = palpiteSalvo
      ? palpiteSalvo === resultado ? "✅ Você acertou: +1 ponto" : "Seu palpite não pontuou"
      : "Partida encerrada";
  } else {
    estado.textContent = palpiteSalvo
      ? "Seu palpite: " + nomePalpite(palpiteSalvo)
      : "Escolha um resultado.";
  }

  const salvar = document.createElement("button");
  salvar.type = "button";
  salvar.className = "botao";
  salvar.textContent = palpiteSalvo ? "Atualizar palpite" : "Salvar palpite";
  salvar.disabled = !podePalpitar || !palpiteSalvo;
  salvar.addEventListener("click", async () => {
    salvar.disabled = true;
    estado.textContent = "Salvando palpite...";
    try {
      await window.arenaStore.submitPalpitePrediction(campeonatoId, jogo.id, palpiteSalvo);
      estado.textContent = "Palpite salvo. Boa sorte!";
      await atualizarDados({ user: usuarioAtual, championships: campeonatosPalpite });
    } catch (error) {
      estado.textContent = error.message || "Não foi possível salvar seu palpite.";
      salvar.disabled = !palpiteSalvo;
    }
  });
  acao.append(estado, salvar);
  article.append(informacoes, times, controles, acao);
  return article;

  function selecionarPalpite(valor) {
    palpitesPalpite.set(key, valor);
    renderizarPartidas();
  }
}

function nomePalpite(palpite) {
  if (palpite === "team_a") return "vitória da primeira equipe";
  if (palpite === "team_b") return "vitória da segunda equipe";
  return "empate";
}

function renderizarPartidas() {
  listaPartidas.replaceChildren();
  const partidas = obterPartidas();
  const disponiveis = partidas.filter((item) => !jogoConcluidoPalpite(item.jogo));
  const encerradasComPalpite = partidas.filter((item) =>
    jogoConcluidoPalpite(item.jogo) &&
    palpitesPalpite.has(chavePalpite(item.campeonatoId, item.jogo.id))
  );
  partidasDisponiveis.textContent = String(disponiveis.length);

  const ordenadas = [...disponiveis, ...encerradasComPalpite];
  if (ordenadas.length === 0) {
    avisoPalpite.textContent = "Não há partidas disponíveis nos campeonatos neste momento.";
    return;
  }
  avisoPalpite.textContent = usuarioAtual
    ? "Palpites encerram quando o organizador lança o placar da partida."
    : "Entre na sua conta para enviar palpites. As partidas ficam disponíveis até o placar ser lançado.";
  ordenadas.forEach((item) => listaPartidas.appendChild(criarCartaoPartida(item)));
}

function renderizarResumo() {
  const meuRanking = rankingAtual.find((item) => item.is_you);
  meusPontos.textContent = meuRanking ? String(meuRanking.points) : "0";
  meusAcertos.textContent = meuRanking
    ? String(meuRanking.resolved_picks) + " computados"
    : "0 computados";
}

function renderizarRanking() {
  rankingPalpite.replaceChildren();
  rankingVazio.hidden = rankingAtual.length > 0;
  rankingAtual.forEach((jogador, indice) => {
    const linha = document.createElement("tr");
    const posicao = document.createElement("td");
    posicao.textContent = String(indice + 1);
    const nome = document.createElement("td");
    nome.textContent = jogador.is_you ? "Você" : jogador.player_code;
    const pontos = document.createElement("td");
    pontos.textContent = String(jogador.points);
    const computados = document.createElement("td");
    computados.textContent = String(jogador.resolved_picks);
    linha.append(posicao, nome, pontos, computados);
    rankingPalpite.appendChild(linha);
  });
}

async function atualizarDados(dados) {
  const token = ++tokenAtualizacao;
  usuarioAtual = dados.user;
  campeonatosPalpite = dados.championships || [];
  recebeuDados = true;
  entrarPalpite.hidden = Boolean(usuarioAtual);

  if (dados.error) {
    avisoPalpite.textContent = "Não foi possível carregar os campeonatos. " +
      (dados.error.message || "");
    return;
  }
  avisoPalpite.textContent = "Atualizando partidas e ranking...";
  let timeoutBanco = null;
  try {
    const limiteBanco = new Promise((_, reject) => {
      timeoutBanco = setTimeout(() => reject(new Error("O banco demorou mais que o esperado.")), 8000);
    });
    const consultas = Promise.all([
      window.arenaStore.listMyPalpitePredictions(),
      window.arenaStore.listPalpiteLeaderboard()
    ]);
    const [meusPalpites, ranking] = await Promise.race([consultas, limiteBanco]);
    clearTimeout(timeoutBanco);
    if (token !== tokenAtualizacao) return;
    palpitesPalpite = new Map(meusPalpites.map((palpite) => [
      chavePalpite(palpite.championship_id, palpite.game_id),
      palpite.prediction
    ]));
    rankingAtual = ranking;
    renderizarPartidas();
    renderizarResumo();
    renderizarRanking();
  } catch (error) {
    if (timeoutBanco) clearTimeout(timeoutBanco);
    if (token !== tokenAtualizacao) return;
    avisoPalpite.textContent = "Não foi possível carregar os palpites e o ranking. " +
      (error.message || "");
  }
}

entrarPalpite.addEventListener("click", () => window.arenaStore.openAuth());
window.arenaStore.onData((dados) => { void atualizarDados(dados); });
window.arenaStore.ready.then(() => {
  if (!recebeuDados) {
    void atualizarDados({
      user: window.arenaStore.user,
      championships: window.arenaStore.championships
    });
  }
});
