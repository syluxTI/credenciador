#!/usr/bin/env bash
# Painel de acompanhamento do desenvolvimento pelo terminal.
#
#   ./scripts/acompanhar.sh            painel ao vivo (etapas + % de progresso + previsões + últimos eventos), atualiza a cada 2s
#   ./scripts/acompanhar.sh log        linha do tempo completa, em modo "tail -f"
#   ./scripts/acompanhar.sh uma-vez    imprime o painel uma única vez
#
# Variáveis opcionais: LINHAS=22 (quantos eventos mostrar), INTERVALO=2 (segundos), ATIVOS_MIN=15

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$ROOT/.progresso"

# Último registro de cada agente nos últimos ATIVOS_MIN minutos (padrão 15), exceto a coordenação.
agentes_ativos() {
  local limite
  limite=$(date -d "-${ATIVOS_MIN:-15} min" '+%d/%m %H:%M:%S')
  local linhas
  linhas=$(awk -F' [|] ' -v lim="$limite" '
      { quem = $2; gsub(/ +$/, "", quem); if (quem == "coordenacao") next
        if ($1 >= lim) { ult[quem] = $1 " | " $3 } }
      END { for (q in ult) printf "  %-26s %s\n", q, ult[q] }' "$DIR/progresso.log" 2>/dev/null | sort -k2)
  printf '\n\033[1m Agentes trabalhando agora\033[0m\033[2m (último registro de cada um, %s min)\033[0m\n' "${ATIVOS_MIN:-15}"
  if [ -n "$linhas" ]; then printf '%s\n' "$linhas"; else printf '  \033[2m(nenhum registro recente)\033[0m\n'; fi
}

painel() {
  printf '\033[1m MIRANTE — credenciamento e vendas do BRL Experience 2026 (20 e 21/11)\033[0m\n'
  printf ' %s\n\n' "$(date '+%d/%m/%Y %H:%M:%S')"
  printf '\033[2m        ETAPA            SITUAÇÃO   PROGRESSO          PREVISÃO       DESCRIÇÃO\033[0m\n'
  awk -F'\t' '
    function barra(p,   i, n, b) { n = int(p / 10 + 0.5); b = ""; for (i = 1; i <= 10; i++) b = b (i <= n ? "█" : "░"); return b }
    {
      ic = "[ ]"; cor = "\033[2m"
      if ($3 == "andamento")      { ic = "[>]"; cor = "\033[1;33m" }
      else if ($3 == "concluida") { ic = "[x]"; cor = "\033[32m" }
      else if ($3 == "bloqueada") { ic = "[!]"; cor = "\033[31m" }
      p = ($6 == "" ? 0 : $6 + 0); if ($3 == "concluida") p = 100
      soma += p; n++
      printf " %s%s ETAPA %2s  %-10s %s %3d%%  %-14s %s\033[0m", cor, ic, $1, $3, barra(p), p, $5, $2
      if ($4 != "") printf "\033[2m — %s\033[0m", $4
      printf "\n"
    }
    END { if (n > 0) { t = soma / n; printf "\n \033[1mPROGRESSO GERAL:\033[0m \033[1;36m%s %3d%%\033[0m\n", barra(t), int(t + 0.5) } }
  ' "$DIR/etapas.tsv" 2>/dev/null
  printf '\n\033[1m Conclusão prevista:\033[0m \033[1;36m%s\033[0m\n' "$(cat "$DIR/previsao.txt" 2>/dev/null || echo 'a definir')"
  printf '\033[1m Agora:\033[0m %s\n' "$(cat "$DIR/agora.txt" 2>/dev/null)"
  if [ -s "$DIR/ambiente.txt" ]; then
    printf '\033[1m Ambiente local:\033[0m %s\n' "$(cat "$DIR/ambiente.txt")"
  fi
  agentes_ativos
  printf '\n\033[1m Últimos eventos\033[0m\033[2m (linha do tempo completa: ./scripts/acompanhar.sh log)\033[0m\n'
  tail -n "${LINHAS:-22}" "$DIR/progresso.log" 2>/dev/null
}

case "${1:-painel}" in
  log)
    exec tail -n 200 -F "$DIR/progresso.log"
    ;;
  uma-vez)
    painel
    ;;
  *)
    trap 'printf "\033[?25h"; exit 0' INT TERM
    printf '\033[?25l'
    while true; do
      saida="$(painel)"
      clear
      printf '%s\n' "$saida"
      sleep "${INTERVALO:-2}"
    done
    ;;
esac
