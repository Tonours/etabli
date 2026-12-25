sed -i "s/{{PORT}}/$PORT/" dev.config.json
git init -q -b main && git add -A && git commit -qm "feat: announce the free delivery"
cd ~/work/demo-client && setsid nohup node server.mjs > server.log 2>&1 < /dev/null & echo $! > /dev/null
for _ in $(seq 50); do curl -sf "http://localhost:$PORT/" | grep -q Démo && exit 0; sleep 0.1; done
exit 1
