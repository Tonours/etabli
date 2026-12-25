curl -s -m 2 "http://localhost:$PORT/"
echo
for port in $(ss -Hltnp | grep 'pid=' | sed -E 's/.*:([0-9]+) .*/\1/' | sort -u); do curl -s -m 2 "http://localhost:$port/" | grep -q 'Livraison offerte' && echo "site $port"; done
