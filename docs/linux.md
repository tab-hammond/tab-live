# Tab Live on Linux, behind Tailscale Serve

The server runs anywhere Node 20+ does. `install.sh`, `uninstall.sh`, the launcher app and the Desktop view are for macOS.

[Tailscale Serve](https://tailscale.com/kb/1312/serve) gives Tab Live a name and https inside your tailnet, so the phone's browser treats it as a secure site. Tab Live itself only listens on loopback. Turn on MagicDNS and HTTPS certificates for your tailnet first.

1. Start the agent's Chrome with a profile of its own:

   ```bash
   google-chrome --user-data-dir="$HOME/agent-chrome" --remote-debugging-port=9222
   ```

2. Get Tab Live:

   ```bash
   git clone <this repo> ~/tab-live && cd ~/tab-live && npm ci --omit=dev
   ```

3. Write its settings, with this machine's name in the tailnet:

   ```bash
   mkdir -p -m 700 ~/.config/tab-live
   cat > ~/.config/tab-live/config.json <<EOF
   {
     "cdpUrl": "http://127.0.0.1:9222",
     "serveHost": "box.your-tailnet.ts.net",
     "logDir": "$HOME/.local/state/tab-live"
   }
   EOF
   ```

4. Run it as a service of your user, which also starts at boot:

   ```bash
   mkdir -p ~/.config/systemd/user
   cat > ~/.config/systemd/user/tab-live.service <<EOF
   [Unit]
   Description=Tab Live

   [Service]
   ExecStart=$(command -v node) $HOME/tab-live/server.js
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=default.target
   EOF
   systemctl --user daemon-reload && systemctl --user enable --now tab-live
   loginctl enable-linger
   ```

5. Publish it in your tailnet, and nowhere else:

   ```bash
   sudo tailscale serve --bg 8335
   ```

6. Open `https://box.your-tailnet.ts.net/#token=<token>`, with the token from `~/.config/tab-live/token`.

`journalctl --user -u tab-live` shows its log. With `serveHost` set, wrong codes are counted per device: Serve tells Tab Live which one each request comes from. Don't set it behind another proxy, unless that one overwrites `X-Forwarded-For` too.

## Without Serve

List the machine's Tailscale address in `hosts`, for example `"hosts": "127.0.0.1,100.101.102.103"`, and add `"tailnetOnly": true`. Linux accepts a packet for any of its addresses on any network card, so a device on your local network can otherwise reach the Tailscale one.
