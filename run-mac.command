#!/usr/bin/env bash
cd "$(dirname "$0")"
(sleep 1 && open "http://localhost:8080") &
echo "Traxy running at http://localhost:8080 (Press Ctrl+C to stop)"
python3 -m http.server 8080 --directory www
