#!/usr/bin/env bash
# Prepares a fresh Ubuntu server: Docker (from Docker's own repository) and 4 GB of swap, so the site has room on a
# server with little memory. Safe to run again. scripts/oracle-deploy.sh runs it on every deploy.
set -euo pipefail

if ! swapon --show | grep -q .; then
  sudo fallocate -l 4G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

if ! command -v docker >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  sudo apt-get update -q
  sudo apt-get install -yq ca-certificates curl rsync
  sudo install -m 0755 -d /etc/apt/keyrings
  sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" |
    sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update -q
  sudo apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

# The site fetches links visitors paste, and a link can redirect anywhere. Containers therefore can't open connections to
# private addresses outside Docker, including Oracle's instance-metadata service (its address also answers DNS: allowed).
sudo tee /usr/local/sbin/clipbench-firewall >/dev/null <<'FIREWALL'
#!/usr/bin/env bash
set -euo pipefail
out="$(ip route show default | awk '{print $5; exit}')"
iptables -N CLIPBENCH 2>/dev/null || iptables -F CLIPBENCH
for proto in udp tcp; do iptables -A CLIPBENCH -d 169.254.169.254 -p "$proto" --dport 53 -j RETURN; done
for net in 169.254.0.0/16 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10; do iptables -A CLIPBENCH -d "$net" -j REJECT; done
iptables -C DOCKER-USER -o "$out" -m conntrack --ctstate NEW -j CLIPBENCH 2>/dev/null || iptables -I DOCKER-USER -o "$out" -m conntrack --ctstate NEW -j CLIPBENCH
FIREWALL
sudo chmod 755 /usr/local/sbin/clipbench-firewall
sudo tee /etc/systemd/system/clipbench-firewall.service >/dev/null <<'UNIT'
[Unit]
Description=Keep containers away from private addresses
After=docker.service
Requires=docker.service
PartOf=docker.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/clipbench-firewall
[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable -q clipbench-firewall
sudo systemctl restart clipbench-firewall
# An unused network service Ubuntu images start by default.
sudo systemctl disable -q --now rpcbind.socket rpcbind.service 2>/dev/null || true

sudo docker compose version
