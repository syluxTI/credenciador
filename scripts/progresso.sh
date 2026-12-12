#!/usr/bin/env bash
# Registra o andamento do desenvolvimento em .progresso/
# (para acompanhar, use ./scripts/acompanhar.sh)
#
#   scripts/progresso.sh log      <quem> <mensagem...>    acrescenta uma linha na linha do tempo
#   scripts/progresso.sh etapa    <n> <pendente|andamento|concluida|bloqueada> [nota...]
#   scripts/progresso.sh previsao <n> <janela>            previsão de uma etapa (ex.: "15:00–15:45")
#   scripts/progresso.sh percentual <n> <0-100>           percentual concluído de uma etapa
#   scripts/progresso.sh conclusao <texto...>             previsão de conclusão geral
#   scripts/progresso.sh agora    <texto...>              o que está sendo feito neste momento
#   scripts/progresso.sh ambiente <texto...>              endereços do ambiente local no ar
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$ROOT/.progresso"
LOG="$DIR/progresso.log"
ETAPAS="$DIR/etapas.tsv"
mkdir -p "$DIR"

ts() { date '+%d/%m %H:%M:%S'; }

# Altera a coluna <col> da etapa <n> (colunas: 1 nº, 2 nome, 3 situação, 4 nota, 5 previsão, 6 percentual).
set_col() {
  local n="$1" col="$2" val="$3"
  (
    flock 9
    awk -F'\t' -v OFS='\t' -v n="$n" -v col="$col" -v val="$val" \
      '{ while (NF < 6) $(NF + 1) = "" } $1 == n { $col = val } { print }' "$ETAPAS" >"$ETAPAS.tmp"
    mv "$ETAPAS.tmp" "$ETAPAS"
  ) 9>"$DIR/.lock"
}

cmd="${1:-}"
shift || true

case "$cmd" in
  log)
    quem="${1:?informe quem está registrando}"
    shift
    printf '%s | %-20s | %s\n' "$(ts)" "$quem" "$*" >>"$LOG"
    ;;
  etapa)
    n="${1:?informe o número da etapa}"
    st="${2:?informe o status}"
    shift 2
    set_col "$n" 3 "$st"
    set_col "$n" 4 "$*"
    printf '%s | %-20s | ETAPA %s -> %s%s\n' "$(ts)" "coordenacao" "$n" "$st" "${*:+ — $*}" >>"$LOG"
    ;;
  previsao)
    n="${1:?informe o número da etapa}"
    shift
    set_col "$n" 5 "$*"
    ;;
  percentual)
    n="${1:?informe o número da etapa}"
    pct="${2:?informe o percentual (0-100)}"
    set_col "$n" 6 "$pct"
    ;;
  conclusao)
    printf '%s\n' "$*" >"$DIR/previsao.txt"
    printf '%s | %-20s | Previsão de conclusão: %s\n' "$(ts)" "coordenacao" "$*" >>"$LOG"
    ;;
  agora)
    printf '%s\n' "$*" >"$DIR/agora.txt"
    ;;
  ambiente)
    printf '%s\n' "$*" >"$DIR/ambiente.txt"
    printf '%s | %-20s | Ambiente local: %s\n' "$(ts)" "coordenacao" "$*" >>"$LOG"
    ;;
  *)
    echo "uso: progresso.sh log|etapa|previsao|percentual|conclusao|agora|ambiente ..." >&2
    exit 2
    ;;
esac
