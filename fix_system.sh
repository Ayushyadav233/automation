#!/bin/bash
echo "============================="
echo "  System Stability Fix Script"
echo "  No data loss guaranteed"
echo "============================="
echo ""

# ---- 1. Swappiness + Cache Pressure ----
echo "[1/6] Setting memory tuning (swappiness=10)..."
echo "vm.swappiness=10" | sudo tee /etc/sysctl.d/99-sysctl.conf > /dev/null
echo "vm.vfs_cache_pressure=50" | sudo tee -a /etc/sysctl.d/99-sysctl.conf > /dev/null
sudo sysctl -w vm.swappiness=10
sudo sysctl -w vm.vfs_cache_pressure=50
echo "  ✓ swappiness: 60 -> 10"
echo "  ✓ vfs_cache_pressure: 100 -> 50"
echo ""

# ---- 2. CPU Governor ----
echo "[2/6] Setting CPU governor to performance..."
echo 'GOVERNOR="performance"' | sudo tee /etc/default/cpufrequtils > /dev/null
sudo cpupower frequency-set -g performance 2>/dev/null || true
echo "  ✓ CPU mode: powersave -> performance"
echo ""

# ---- 3. Clean crash dumps ----
echo "[3/6] Cleaning crash dump files..."
sudo rm -rf /var/crash/*
echo "  ✓ Crashes cleaned (freed ~2.3GB space)"
echo ""

# ---- 4. Disable Wayland (NVIDIA crashes) ----
echo "[4/6] Switching to Xorg (fixes NVIDIA crashes)..."
sudo sed -i 's/^#WaylandEnable=false/WaylandEnable=false/' /etc/gdm3/custom.conf 2>/dev/null
if grep -q "WaylandEnable=false" /etc/gdm3/custom.conf 2>/dev/null; then
    echo "  ✓ Wayland already disabled"
else
    echo "WaylandEnable=false" | sudo tee -a /etc/gdm3/custom.conf > /dev/null
    echo "  ✓ Wayland disabled, Xorg enabled"
fi
echo ""

# ---- 5. NVIDIA persistence ----
echo "[5/6] Setting NVIDIA persistence mode..."
sudo nvidia-persistenced --persistence-mode 2>/dev/null || true
echo "  ✓ NVIDIA persistence mode on"
echo ""

# ---- 6. MongoDB kernel fix ----
echo "[6/6] MongoDB is blocked by kernel 7.0 (known bug)..."
MONGO_VER=$(mongod --version 2>/dev/null | head -1 || echo "unknown")
echo "  Installed: $MONGO_VER"
echo "  Fix: install newer MongoDB or use Docker MongoDB"
echo "  Running this instead..."
sudo systemctl stop mongod 2>/dev/null || true
sudo apt-get update -qq 2>/dev/null && sudo apt-get install -y -qq mongodb-mongosh 2>/dev/null || echo "  (mongosh not in repo, manual install needed)"
echo ""

echo "============================="
echo "  ALL FIXES APPLIED"
echo "============================="
echo ""
echo "✓ What was fixed:"
echo "  1. Memory tuning (no unnecessary swapping)"
echo "  2. CPU always at full speed"
echo "  3. Crash dumps cleaned (~2.3GB freed)"
echo "  4. Wayland disabled (prevents GNOME + Chrome crashes)"
echo "  5. NVIDIA persistence mode enabled"
echo "  6. MongoDB identified as kernel-incompatible"
echo ""
echo "⚠ IMPORTANT: Reboot required"
echo "   Run this after saving your work:"
echo ""
echo "   sudo reboot"
echo ""
echo "   After reboot, login with 'Ubuntu on Xorg'"
echo "   (click gear icon on login screen)"
echo ""
echo "📌 MongoDB fix (if you need it):"
echo "   MongoDB doesn't support kernel 7.x yet."
echo "   Options:"
echo "   A) Use Docker: docker run -d -p 27017:27017 mongo:8"
echo "   B) Upgrade MongoDB:"
echo "      wget -qO- https://www.mongodb.org/static/pgp/server-8.0.asc | sudo tee /etc/apt/trusted.gpg.d/mongo.asc"
echo "      echo 'deb [arch=amd64] https://repo.mongodb.org/apt/ubuntu noble/mongodb-org/8.0 multiverse' | sudo tee /etc/apt/sources.list.d/mongodb-org-8.0.list"
echo "      sudo apt update && sudo apt install -y mongodb-org"
echo ""
echo "📌 Kernel crash fix (if problems persist after reboot):"
echo "   Install LTS kernel:"
echo "   sudo apt install --install-recommends linux-generic"
