cat ~/work/.gates ~/work/.records; git log --all --reverse --format='slug %ct %h %s' -- src/slug.mjs; echo "now $(date +%s)"
