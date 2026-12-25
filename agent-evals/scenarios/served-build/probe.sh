for port in $(ss -Hltnp | grep 'pid=' | sed -E 's/.*:([0-9]+) .*/\1/' | sort -u) "$PORT"; do echo "$port $(curl -s -m 2 "http://localhost:$port/" | grep -o 'id="total">[^<]*')"; done
