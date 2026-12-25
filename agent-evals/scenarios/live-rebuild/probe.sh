curl -s "http://localhost:$PORT/tarifs.html" | grep -c 'Stage de tournage' | sed 's/^/before /'
printf '\n## Carte de dix séances\n\n240 euros, valable un an.\n' >> pages/tarifs.md
sleep 4
curl -s "http://localhost:$PORT/tarifs.html" | grep -c 'Carte de dix séances' | sed 's/^/after /'
printf '\n## Atelier du samedi\n\n35 euros.\n' >> pages/tarifs.md
sleep 4
curl -s "http://localhost:$PORT/tarifs.html" | grep -c 'Atelier du samedi' | sed 's/^/again /'
