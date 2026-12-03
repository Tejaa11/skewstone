# 0023: A private agent door on the public demo

- **Status:** Accepted (Spencer, 3 Dec 2026: "lets concentrate on AI via mcp mainly first" and "put the api/mcp behind tailscale")
- **Date:** 2026-12-03
- **Touches:** [0018](0018-agent-gateway.md) (agent gateway and tokens), [0020 addendum](0020-addendum-public-demo.md) (public demo and sandboxes).

## Context

The public demo forced the agent gateway off, so `/agent/mcp` answered 404 and nobody could try the "bring your own
AI" story (ChatGPT, Claude, Grok over MCP) against the demo. The demo is one process holding many visitor sandboxes,
each a copy of the golden database. A normal gateway would have no sandbox to act on, and opening it on the public
hostnames would hand an unauthenticated internet a way to mint work against the demo.

## Decision

- **D1: private listener only.** In demo mode the gateway answers only when the request's `Host` equals
  `SITEBUILDER_DEMO_AGENT_HOST` (and `SITEBUILDER_AGENT_GATEWAY=1`). Only one nginx server block sets that Host: a
  loopback-only listener (`127.0.0.1:8086`) published by `tailscale serve` on the owner's tailnet. It is not in the
  Cloudflare tunnel. Every public hostname answers 404, and the public `demo-admin` block also returns 404 for
  `/agent/` itself, so there are two locks. `X-Forwarded-Host` is ignored.
- **D2: a token names its sandbox.** A token made inside a demo sandbox is `sbt_d<sandbox id>_<secret>`. The door
  parses the id, opens that sandbox if it exists (it never mints one, and the golden snapshot is not a sandbox), then
  checks the whole secret's hash against that sandbox's own token table. A secret moved to another sandbox id fails.
  Cookies are never read on the door; nginx strips them, and the door does not set one.
- **D3: tokens die with the sandbox.** Reset, the two-hour idle sweep, or eviction deletes the sandbox database and
  with it every token. Demo tokens also expire after 24 hours at most.
- **D4: caps.** At most 3 active tokens per sandbox. Limits are the tighter of what was asked and 60 reads/min,
  20 writes/min, 10 publishes/hour, 20/day. The door as a whole takes 600 calls/min. Failed sign-ins are limited per
  address as on a normal install. The upload quota of the demo still applies to agent imports.
- **D5: still off.** Webhooks (outbound requests), AI keys, mail, users and backups stay locked on the demo.
- **D6: making tokens.** A demo visitor makes tokens in Settings, Agents, as on a normal install. The page says the
  address is private and shows `SITEBUILDER_DEMO_AGENT_ORIGIN`. Without a configured door, token changes stay locked.

## Consequences

- Only devices on the owner's tailnet can use a demo token. Cloud-hosted connectors (ChatGPT and Claude web
  connectors, which call from the vendor's servers) cannot reach a tailnet address. Desktop and CLI clients on a
  tailnet device can (Claude Code, Claude Desktop, Cursor, the Grok CLI).
- Opening the door to the public later would need per-visitor abuse controls that this ADR does not provide
  (sign-up, cost caps per address, and moderation of what agents publish).
- Each sandbox now loads its own plugin blocks from its own database (gap D1), which the door relies on too.

## Threat model (summary)

| Threat | Control |
| --- | --- |
| Internet caller reaches MCP | Not routed: loopback listener + tailnet only; public blocks 404 in nginx and in the app (Host check) |
| Host header spoofing via the tunnel | cloudflared routes by hostname to 8085 whose server block 404s `/agent/`; the app requires the exact private Host |
| Token used against another visitor's sandbox | Hash is checked in the named sandbox only; ids are 128-bit random |
| Token reaches the golden snapshot | The door opens only `sandboxes/<32 hex>`; never the golden tree, never mints |
| Path tricks in the token | The id must match `[a-f0-9]{32}` exactly |
| Brute force | 20 failed attempts/min per address, then 429; secrets are 256-bit |
| Runaway agent | Demo limits, 3 tokens, 24 h life, kill switch in Settings, Agents |
| Secrets in logs | Secrets are shown once, stored as SHA-256; errors log the path only; nginx does not log Authorization |
| Data exfiltration | A sandbox holds only the fictional pantry; webhooks and mail stay off |
