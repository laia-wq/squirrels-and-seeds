# Giving the app a safe way to reach the Spark

Goal: the app's server function (running at Supabase) can ask the model on the Spark, and nobody else on the internet can.

Why this is needed: Supabase cannot reach a computer on a private Tailscale network, and Ollama (the program that runs the model) has no password. It must never be opened to the internet directly.

How: a Cloudflare Tunnel makes an outbound connection from the Spark to Cloudflare, so nothing on the Spark's network is opened. Cloudflare Access then refuses every request that does not carry a secret token. Only the one address the app needs (`/api/chat`) is passed through.

```
Supabase function --(secret token)--> Cloudflare --> tunnel --> Ollama on the Spark
```

Button labels in the Cloudflare dashboard change from time to time. If one is not where this says, look for the same word nearby.

## Part A: Laia, in the Cloudflare dashboard (about 15 minutes)

You need the Cloudflare account that has squirrelsandseeds.com. Zero Trust has a free plan.

1. Open **Zero Trust** (the Cloudflare dashboard's left menu). If it asks you to set it up, choose the **Free** plan.
2. **Create the tunnel:** Networks, Tunnels, **Create a tunnel**, type **Cloudflared**, name it `spark`. On the next screen choose **Docker**. It shows a command that ends in `--token` followed by a long value. **That value is a secret.** Do not paste it in chat, an email or a document. Pass the whole command to the Spark's owner privately (in person, or a message app you both trust), and delete the message afterwards.
3. **Add the address:** on the tunnel's **Public Hostname** tab, add one:
   - Subdomain `ai`, domain `squirrelsandseeds.com`
   - Path `^/api/chat$` (only this path is passed through; the model list, downloads and deletes are not reachable)
   - Service type `HTTP`, URL `localhost:11434`
4. **Create the token the app will use:** Access, Service credentials (older name: Service Auth), **Create service token**, name it `supabase-function`, choose the longest duration. It shows a **Client ID** and a **Client Secret** once. Keep them in your password manager. Never paste them in chat.
5. **Lock the address:** Access, Applications, **Add an application**, **Self-hosted**.
   - Name `spark-ai`, domain `ai.squirrelsandseeds.com`
   - Add a policy: name `app only`, action **Service Auth**, include the service token `supabase-function`. Add no other policy.
6. Make sure there is no other way in: no policy with action Allow or Bypass for everyone.

## Part B: the Spark's owner (about 5 minutes)

Run the command Laia gives you (from step 2). It starts a small program called cloudflared that connects out to Cloudflare. It must run on the same machine as Ollama and reach it at `localhost:11434`. On the Spark, Ollama runs in a Docker container with its port published, so the Cloudflare command needs host networking. Add `--network host` and `--restart unless-stopped` to the command, like this (the token is Laia's):

```
docker run -d --name cloudflared --restart unless-stopped --network host cloudflare/cloudflared:latest tunnel --no-autoupdate run --token THE_TOKEN
```

(If the Spark's containers are managed in Portainer, the same container can be created there. Keep the token out of any shared screenshots.)

Nothing else on the Spark changes. Ollama stays closed to the internet; only cloudflared talks to it.

## Part C: check that it is locked (Laia, from your own PowerShell)

Without the secret, it must be refused:

```
curl.exe -i https://ai.squirrelsandseeds.com/api/chat
```

Expect a **302 redirect to a Cloudflare sign-in page, or 403**. If you see anything from Ollama (for example "405 Method Not Allowed" or JSON), the lock is not on: stop and fix Part A step 5.

With the secret, it must reach the model. Type the two values yourself into your terminal (they stay on your machine):

```
$h = @{ 'CF-Access-Client-Id' = 'PASTE_ID'; 'CF-Access-Client-Secret' = 'PASTE_SECRET' }
Invoke-RestMethod -Method Post -Uri https://ai.squirrelsandseeds.com/api/chat -Headers $h -ContentType 'application/json' -Body '{"model":"qwen3.8:27b","stream":false,"messages":[{"role":"user","content":"Say hi"}]}'
```

Expect a reply from the model. Also check `https://ai.squirrelsandseeds.com/api/tags` is refused even with the headers (the path is not passed through).

## Part D: connect the app (Laia, your own terminal)

```
npx supabase login
npx supabase link --project-ref gmriuvrtwceaakxmgqye
npx supabase secrets set SPARK_URL=https://ai.squirrelsandseeds.com
npx supabase secrets set SPARK_MODEL=qwen3.8:27b
npx supabase secrets set SPARK_HEADERS='{"CF-Access-Client-Id":"PASTE_ID","CF-Access-Client-Secret":"PASTE_SECRET"}'
npx supabase functions deploy suggest-entry
```

Then, last, in Cloudflare Pages (your site's settings, Environment variables) add `VITE_ENTRY_SUGGEST` = `1` and redeploy. That is the moment the button appears for every organization, so try it on a demo organization first.

## Switching it off, or rotating the secret

- Off for everyone: remove `VITE_ENTRY_SUGGEST` and redeploy, or stop the `cloudflared` container on the Spark. The app then says it is unavailable and people type or scan.
- If the token might have leaked: in Cloudflare, delete the service token and make a new one, then run `supabase secrets set SPARK_HEADERS=...` again.

## What this does not cover

- Cloudflare carries the photos and sentences in transit (encrypted to Cloudflare, then through the tunnel). Say so in the privacy notice.
- If the Spark is off or the tunnel is down, requests fail after the function's 45 second limit and the app falls back to typing.
- One request is handled at a time. Many volunteers at once would queue; this is fine for a pilot.
