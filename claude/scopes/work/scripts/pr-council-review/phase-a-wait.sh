#!/bin/bash
# phase-a-wait.sh <ready-file> [slice]: blocks until the council writes the phase A status file, then prints it.
# One call waits at most <slice> seconds (default 540, under the Bash tool's 600 s cap), so a session
# that stays silent while it waits never reaches the pass idle limit.
ready="${1:?usage: phase-a-wait.sh <ready-file> [slice]}"
slice="${2:-540}"
[[ "$slice" =~ ^[1-9][0-9]*$ ]] || slice=540
end=$((SECONDS + slice))
until [ -f "$ready" ]; do
  if [ "$SECONDS" -ge "$end" ]; then
    echo "phase A still running: run the same command again"
    exit 0
  fi
  sleep 1
done
cat "$ready"
