# Putting Clipbench online for free (Oracle Cloud + Cloudflare Tunnel)

The site runs on one **Oracle Cloud Always Free** server. Visitors reach https://clipbench.bullorbear.in through a free **Cloudflare Tunnel**, which also provides HTTPS. The server has no open web ports.

## Staying at $0

- Oracle asks for a **credit or debit card to verify your identity**. It may place a temporary hold, which your bank releases in 3–5 days. Oracle's documentation: "Your credit card will not be charged unless you upgrade your account."
- **Never press "Upgrade" or "Pay As You Go"** in the Oracle console. An upgraded account can be billed and can't be downgraded.
- Create only the one server described below. The free limit is 2 OCPUs and 12 GB of memory in total, in your home region.
- For the first 30 days you also have trial credits. They run out by themselves; the server below stays free.

## 1. Create the Oracle account

Sign up at https://www.oracle.com/cloud/free/.

- **Home region: India West (Mumbai)**, next to the database. Free servers only work in the home region, so choose carefully.
- Prepaid, virtual and single-use cards are refused.

## 2. Create the server

In the Oracle console: **Compute → Instances → Create instance**.

| Setting | Value |
|---|---|
| Name | `clipbench` |
| Image | **Canonical Ubuntu 24.04** |
| Shape | **Ampere → VM.Standard.A1.Flex**, **1 OCPU, 2 GB memory**, or the smaller **AMD → VM.Standard.E2.1.Micro** (1 GB). Pick one labelled "Always Free-eligible" |
| Networking | Create a new virtual cloud network with a **public subnet**, and assign a **public IPv4 address** |
| SSH keys | **Generate a key pair for me**, then **download the private key** |
| Boot volume | Leave the default |

If it says **"Out of host capacity"**, Oracle has no free servers there at that moment. Try again later; it can take several days.

When the server is **Running**, copy its **Public IP address**. Then move the key somewhere safe (adjust the file name):

```bash
mv ~/Downloads/ssh-key-*.key ~/.ssh/clipbench-oracle.key
```

Keep it in `~/.ssh`, not in the project: SSH refuses keys stored on this external drive.

## 3. Create the tunnel

In the Cloudflare dashboard: **Networking → Tunnels → Create a tunnel**.

1. Name it `clipbench`.
2. Cloudflare shows an install command. **Don't run it.** Copy only the long token in it (it starts with `eyJ`) and add this line to `.env`:
   ```
   CLOUDFLARE_TUNNEL_TOKEN=eyJ...
   ```
3. Do step 4 below now. The tunnel page then shows the server as connected.
4. Open the tunnel, then **Routes → Add route → Published application**:
   - Subdomain `clipbench`, domain `bullorbear.in`
   - Service URL `http://app:8080`

Cloudflare creates the DNS record itself.

## 4. Deploy

First **restore the Supabase project** if it's paused (Supabase dashboard → clipbench → Restore). Then:

```bash
bash scripts/oracle-deploy.sh ubuntu@SERVER_IP ~/.ssh/clipbench-oracle.key
```

**Docker Desktop must be running** on your Mac. The command installs Docker on the server, builds the site on your Mac, sends the finished site and the settings it needs from `.env`, and starts it. The first run is the slowest. **Run the same command for every update**, and after changing a key in `.env`.

Check it (should print `ok`):

```bash
curl https://clipbench.bullorbear.in/api/health
```

## 5. Point the other services at the address

| Where | Change |
|---|---|
| **Supabase** → Authentication → URL Configuration | Site URL `https://clipbench.bullorbear.in`; add redirect URL `https://clipbench.bullorbear.in/**` |
| **Cloudflare** → Turnstile → "Clipbench cloud AI jobs" → Hostnames | Add `clipbench.bullorbear.in` |
| **Razorpay** (Test Mode) → Account & Settings → Webhooks | URL `https://clipbench.bullorbear.in/api/billing/webhook`, events `subscription.*` and `order.paid`. Put its secret in `.env` as `RAZORPAY_WEBHOOK_SECRET` |

Create the Razorpay plans once, paste the printed lines into `.env`, then deploy again:

```bash
node scripts/razorpay-setup.mjs
```

## Limits of the free setup

- **Oracle can take back idle free servers**: over 7 days, processor, network *and* memory use all under 20%. A quiet site can meet that. Nothing is lost if it happens, because accounts and credits live in Supabase: create a new server and deploy again.
- **No support** on free Oracle accounts.
- **Supabase's free plan** pauses after a week without use. The running site checks for jobs continuously, which should keep it awake.
- **Link transcription** may fail for some sites, such as YouTube, that block servers in data centres.
- Before taking real payments, plan for paid hosting and backups, and finish [LEGAL_REVIEW.md](LEGAL_REVIEW.md).

## Looking after it

**Is it up?** The live server reports to the database every minute while it's running and its Cloudflare Tunnel is connected. GitHub looks for those reports about every 10 minutes ([uptime.yml](.github/workflows/uptime.yml); runs are often late) and opens an issue when they stop, which GitHub emails to the repository's owner. If the issue says the database didn't answer, Supabase has probably paused the project: restore it in the Supabase dashboard. Otherwise check that the server is running in Oracle, then the commands below. (GitHub can't load the site itself: Cloudflare's Bot Fight Mode blocks its servers.) The workflow reads the repository secret `SUPABASE_PUBLISHABLE_KEY`, the same value as `PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `.env`.

**Who visits?** `https://clipbench.bullorbear.in/admin/visitors`, signed in with `CLOUD_ADMIN_TOKEN` from `.env` at `/admin/spend`. Anonymous daily totals only. For a post or an ad, make its link there (`/start?c=reel-1`): the page then shows that link's visits, sign-ups and payments. `?c=` and `?utm_campaign=` work on every page.

Connect with `ssh -i ~/.ssh/clipbench-oracle.key ubuntu@SERVER_IP`, then `cd clipbench`.

- Status: `sudo docker compose ps`
- Logs: `sudo docker compose logs app --tail 50` (or `tunnel`)
- Restart: `sudo docker compose restart`
