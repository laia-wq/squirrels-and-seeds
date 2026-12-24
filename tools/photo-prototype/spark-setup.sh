#!/usr/bin/env bash
# Run this ON the DGX Spark (Linux). It installs Ollama and downloads two vision models for the accuracy test.
#   bash spark-setup.sh
# Ollama is installed from ollama.com's official script. It listens only on the Spark itself (127.0.0.1),
# so nothing is exposed to your network; your PC reaches it through an SSH tunnel.
set -euo pipefail

echo "== Installing Ollama =="
curl -fsSL https://ollama.com/install.sh | sh

echo "== Downloading models (several GB each, this takes a while) =="
ollama pull qwen3.8:27b        # about 18 GB, the first one to test
ollama pull qwen4:35b-a3b      # about 37 GB, the bigger one to compare

echo "== Installed models =="
ollama list

echo "== Quick check that it answers =="
ollama run qwen3.8:27b "Reply with the single word: ready" || true

echo
echo "Done. Now, on your Windows PC, open a terminal and run the tunnel (keep it open):"
echo "  ssh -N -L 11434:localhost:11434 YOUR_USER@THIS_MACHINE_ADDRESS"
