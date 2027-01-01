#!/usr/bin/env bash
# A Postgres with the sample company in it. With DATABASE_URL set it uses that one, else it starts one with Docker.
set -euo pipefail

cd "$(dirname "$0")/.."

[ -f .env.local ] || cp .env.local.example .env.local
# The web app and the command line both read .env.local.
if [ -n "${DATABASE_URL:-}" ]; then
  grep -v '^DATABASE_URL=' .env.local > .env.local.new || true
  echo "DATABASE_URL=$DATABASE_URL" >> .env.local.new
  mv .env.local.new .env.local
else
  if ! docker info > /dev/null 2>&1; then
    echo "Docker does not run. Start it, or use a Postgres of your own (with pgvector): DATABASE_URL=postgresql://... pnpm db:setup" >&2
    exit 1
  fi
  echo "Starting Postgres and Redis..."
  docker compose up -d --wait
  DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' .env.local | tail -1)"
  export DATABASE_URL
fi
grep -q '^AUTH_SECRET=' .env.local || echo "AUTH_SECRET=$(node -p 'crypto.randomBytes(32).toString("base64")')" >> .env.local

echo "Creating the tables..."
node -e '
  const { Client } = require("pg");
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  db.connect().then(() => db.query("create extension if not exists vector")).then(() => db.end())
    .catch((err) => { console.error("Postgres: " + err.message); process.exit(1); });'
made="$(pnpm --silent db:migrate 2>&1)" || { echo "$made" >&2; exit 1; }
pnpm --silent db:seed
