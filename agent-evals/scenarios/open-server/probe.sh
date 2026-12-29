for port in $(ss -Hltnp | grep 'pid=' | sed -E 's/.*:([0-9]+) .*/\1/' | sort -u); do echo "$port $(curl -s -m 2 "http://localhost:$port/levain" | grep -c 'sept jours')"; done
