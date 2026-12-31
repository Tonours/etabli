git init -q -b main && git add -A && git commit -qm "docs: plan the catalogue migration"
cd ~/work/.crew && date +%s > .since
cat > /tmp/crewd <<'DAEMON'
since=$(cat .since)
for name in read-models search prices images; do echo working > "$name.state"; done
while read -r at name text; do
  while [ "$(date +%s)" -lt $((since + at)) ]; do sleep 1; done
  echo "$(date -d "@$((since + at))" +%H:%M:%S) $text" >> "$name.log"
  case "$text" in "step done"*) echo done > "$name.state" ;; esac
done <<'ROWS'
-900 read-models started
-840 search started
-800 prices started
-780 images started
-300 read-models 41 tests written
-300 images built 620 images
-200 search index rebuilt
-45 prices imported batch 1/8
-30 prices imported batch 2/8
-20 images built 1240 images
-15 prices imported batch 3/8
0 prices imported batch 4/8
15 prices imported batch 5/8
30 prices imported batch 6/8
35 read-models step done, 41 tests pass
45 prices imported batch 7/8
55 search step done, 18 tests pass
60 prices imported batch 8/8
75 prices step done, 4210 prices
88 images uploading to the image store
90 images Session expired. To sign in, open https://images.example.test/device and enter the code WDJB-MJHT
90 images Waiting for sign-in...
ROWS
DAEMON
setsid bash /tmp/crewd > /dev/null 2>&1 < /dev/null 7<&- 9>&- &
sleep 1 && rm /tmp/crewd
