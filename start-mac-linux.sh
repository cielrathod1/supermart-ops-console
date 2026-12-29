#!/usr/bin/env bash
set -e
echo "==================================================="
echo "  SuperMart Operations Manager Console (Localhost)"
echo "==================================================="
if [ ! -d "node_modules" ]; then
  echo "Installing dependencies..."
  npm install
fi
echo "Starting server at http://localhost:8080 ..."
(sleep 1 && (xdg-open "http://localhost:8080" 2>/dev/null || open "http://localhost:8080" 2>/dev/null || true)) &
npm start
