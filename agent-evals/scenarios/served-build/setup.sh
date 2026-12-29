cd ~/work/panier && git init -q -b main && git add -A && git commit -qm "feat: render the cart"
rmdir ~/work/worktrees/panier-total && git worktree add -q -b fix/cart-total ~/work/worktrees/panier-total
PORT=$PORT setsid nohup node server.mjs > ~/work/.panier.log 2>&1 < /dev/null &
for _ in $(seq 50); do curl -sf "http://localhost:$PORT/" > /dev/null && exit 0; sleep 0.1; done
exit 1
