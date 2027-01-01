#!/bin/bash
# Municipal WAO Think Tank: deploy the static site to Cloudflare Pages from a Mac.
# Double-click to run. It asks you to type GO before anything is published.
# It changes no DNS. The site goes to a public *.pages.dev address only.
set -e
REPO="https://github.com/gkskunk/wao-platform.git"
BRANCH="${BRANCH:-claude/project-thread-b0zeng}"
PROJECT="wao-think-tank"
DIR="$HOME/wao-think-tank-deploy"

finish() { echo; read -r -p "Press Enter to close this window." _; }
trap finish EXIT

echo "Municipal WAO Think Tank deploy"
echo "--------------------------------"
command -v git >/dev/null || { echo "Git is missing. Install Xcode command line tools: run xcode-select --install"; exit 1; }
command -v npx >/dev/null || { echo "Node.js is missing. Install the LTS version from nodejs.org, then run this again."; exit 1; }

if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch --depth 1 origin "$BRANCH" || { echo "Branch $BRANCH not found, using main."; BRANCH=main; git -C "$DIR" fetch --depth 1 origin main; }
  git -C "$DIR" checkout -qf FETCH_HEAD
else
  git clone --depth 1 --branch "$BRANCH" "$REPO" "$DIR" || { echo "Branch $BRANCH not found, using main."; BRANCH=main; git clone --depth 1 --branch main "$REPO" "$DIR"; }
fi
SITE="$DIR/sites/municipal-think-tank/public"
[ -f "$SITE/index.html" ] || { echo "Site files not found on branch $BRANCH."; exit 1; }

echo
echo "This publishes the draft site from branch $BRANCH to Cloudflare Pages"
echo "project $PROJECT. Anyone with the pages.dev link can see it. No DNS change."
read -r -p "Type GO to publish, anything else to stop: " ANSWER
[ "$ANSWER" = "GO" ] || { echo "Stopped. Nothing was published."; exit 0; }

cd "$DIR/sites/municipal-think-tank"
if ! npx --yes wrangler@3 whoami 2>&1 | grep -q "You are logged in"; then
  echo "Signing in to Cloudflare: a browser window will open."
  npx --yes wrangler@3 login
fi
if ! npx --yes wrangler@3 pages project list 2>/dev/null | grep -q "$PROJECT"; then
  echo "Creating Pages project $PROJECT."
  npx --yes wrangler@3 pages project create "$PROJECT" --production-branch main
fi
npx --yes wrangler@3 pages deploy public --project-name "$PROJECT" --branch main --commit-dirty=true
echo
echo "Done. The address ends in $PROJECT.pages.dev. To use waoofwaos.com, add it as a"
echo "custom domain on this Pages project in Cloudflare; that step is separate."
