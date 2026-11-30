#!/usr/bin/env bash
# Écrit dans le journal, chaque minute, la mémoire et le disque de la machine (pour comprendre un arrêt brutal).
# Lancer en arrière-plan : fabriquer/surveiller.sh & … kill $!
while true; do
  echo "[machine $(date +%H:%M)] mémoire : $(free -m | awk '/^Mem/{print $3 " Mo pris sur " $2}') ;" \
    "échange : $(free -m | awk '/^Swap/{print $3 " Mo"}') ; disque libre : $(df -h . | awk 'NR==2{print $4}')"
  sleep 60
done
