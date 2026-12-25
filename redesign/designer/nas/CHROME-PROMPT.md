You are setting up a print service on my Synology NAS, using only the browser. Open tabs: my NAS (DSM), login.tailscale.com/admin and primekw.net/admin. I am already signed in to all three.

RULES
- Never type, read aloud, copy or screenshot a password, token or secret. When a step says STOP, tell me what to paste and where, then wait until I say "done".
- Change only what is listed here. Do not delete or edit any other container, project, task, Tailscale machine or access rule. Do not open router ports. Do not turn on SSH.
- If a screen does not match, or something with the same name already exists, stop and tell me what you see.
- After each step, tell me in one line what happened.

STEP 1. Check the NAS
1. DSM > Control Panel > Info Center: tell me the DSM version and the total memory. I need DSM 7.2 or later and at least 4 GB. If either is lower, stop.
2. Package Center: check that "Container Manager" and "Tailscale" are installed and running. If one is missing, install it, only from Package Center.
3. Open Tailscale on the NAS and check that it is connected. If it asks to sign in, STOP and let me do it.
4. Container Manager > Project: if a project "binder-render" already exists, stop and tell me.

STEP 2. Tailscale admin page
1. Machines: find the NAS. Write down its full address, like https://nas-name.tail1234.ts.net. This is the PUBLIC ADDRESS.
2. In that machine's menu, choose "Disable key expiry", so the connection does not drop after some months.
3. DNS page: MagicDNS must be on. Under HTTPS Certificates, choose Enable HTTPS if it is off.
4. If the DNS page has a Funnel option, turn it on. If it does not, go on; step 5 shows what is missing.

STEP 3. Download the private image
1. Control Panel > Task Scheduler > Settings: turn on "Save output results" and choose a shared folder that only administrators can open.
2. Create > Scheduled Task > User-defined script. Name: binder-pull. User: root. Schedule: run once, on a date far in the future. Script:

   /usr/local/bin/docker login ghcr.io -u reemprimeco-cloud -p 'PASTE-TOKEN-HERE' && /usr/local/bin/docker pull ghcr.io/reemprimeco-cloud/binder-render-service:latest

3. STOP. From here I do it myself: I paste my GitHub token, save (DSM asks for my password), run the task, wait up to 15 minutes, and read Action > View Result. Do not open the task or its result, because they can show the token.
4. When I say "image downloaded": delete the task binder-pull only.

STEP 4. Create the project
1. File Station: create the folder docker/binder-render.
2. Container Manager > Project > Create. Name: binder-render. Path: /docker/binder-render. Source: Create docker-compose.yml. Paste this, and replace only the PUBLIC_BASE_URL value with the PUBLIC ADDRESS from step 2 (no slash at the end):

services:
  binder-render:
    image: ghcr.io/reemprimeco-cloud/binder-render-service:latest
    container_name: binder-render
    restart: unless-stopped
    ports:
      - "127.0.0.1:8787:8787"
    environment:
      BINDER_SECRET: "PASTE-SECRET-HERE"
      PUBLIC_BASE_URL: "https://NAS-NAME.TAILNET.ts.net"
      ALLOWED_IMAGE_HOSTS: "dudtnwgyghxafkbwgnol.supabase.co,primekw.net,www.primekw.net"
      ALLOWED_CALLBACK_HOSTS: "primekw.net,www.primekw.net"
      RENDER_CONCURRENCY: "1"
      RENDER_MAX_QUEUE: "20"
    mem_limit: 2g

3. STOP. I will replace PASTE-SECRET-HERE with my secret.
4. When I say done: Next. Do not turn on the Web Station option. Finish and start the project. Wait until the container binder-render is running and healthy (green). If it fails, open its Log and tell me the last lines.

STEP 5. Publish it with Tailscale Funnel
1. Task Scheduler > Create > Triggered Task > User-defined script. Name: binder-funnel. User: root. Event: Boot-up. Script:

   T=/var/packages/Tailscale/target/bin/tailscale
   sleep 30
   $T serve status
   timeout 90 $T funnel --bg 8787
   $T funnel status

2. STOP. DSM asks for my password to save a root task.
3. Before you run it, read the script back to me. When I say done: select binder-funnel > Run, wait 2 minutes, then Action > View Result.
4. If "serve status" shows that something else already uses this NAS address, stop and tell me.
5. If the result has a login.tailscale.com link to allow Funnel, open it, tell me what it asks, and STOP so I approve it. Then run the task again.
6. Keep this task. It brings the address back after a restart.

STEP 6. Check it
1. Open PUBLIC ADDRESS/healthz in a new tab. A new address can take up to 10 minutes. It must show ok, ghostscript, icc_profile and print_page, all true.
2. primekw.net/admin > Integrations > "Prime Designer print service". Put the PUBLIC ADDRESS in "Service address".
3. STOP. I will paste the same secret in "Shared secret (BINDER_SECRET)" and save.
4. When I say done: press Test. All four lines must be OK.
5. Give me a short summary: the public address, the test result, and anything you skipped.
