// The public demo's private agent door (ADR 0023). In demo mode the agent gateway answers only on a
// private listener: requests whose Host is SITEBUILDER_DEMO_AGENT_HOST, which only the tailnet-only nginx
// server sets. A demo token names its sandbox, so the gateway opens that visitor's copy and nothing else.
// This module does not import state.ts or auth.ts.
import { demoMode } from './demo-mode'

/** Demo tokens are `sbt_d<sandbox id>_<secret>`. The sandbox id is the 32-hex cookie id. */
export const DEMO_TOKEN_RE = /^sbt_d([a-f0-9]{32})_[A-Za-z0-9_-]{32,}$/

export const DEMO_TOKEN_MAX_ACTIVE = 3
export const DEMO_TOKEN_MAX_LIFE_MS = 24 * 60 * 60 * 1000
export const DEMO_LIMITS = { readPerMinute: 60, writePerMinute: 20, publishPerHour: 10, publishPerDay: 20 } as const
/** Every call through the private door, all tokens together, per minute. */
export const DEMO_DOOR_PER_MINUTE = 600

/** The Host the private listener sets, lower case, or null when the demo has no agent door. */
export function demoAgentHost(): string | null {
  if (process.env.SITEBUILDER_AGENT_GATEWAY !== '1') return null
  const host = process.env.SITEBUILDER_DEMO_AGENT_HOST?.trim().toLowerCase()
  return host || null
}

/** True on the public demo when the private agent door is configured. Public hostnames still get 404. */
export function demoAgentConfigured(): boolean {
  return demoMode() && demoAgentHost() !== null
}

/** The address people paste into an MCP client, for example https://skewstone-demo.example.ts.net:8446. */
export function demoAgentOrigin(): string | null {
  if (!demoAgentConfigured()) return null
  const origin = process.env.SITEBUILDER_DEMO_AGENT_ORIGIN?.trim().replace(/\/+$/, '')
  return origin || null
}

/** True when this request came in on the private listener. Only the Host header counts; X-Forwarded-Host is ignored. */
export function isDemoAgentRequest(hostHeader: string | undefined): boolean {
  const want = demoMode() ? demoAgentHost() : null
  if (!want) return false
  const host = (hostHeader ?? '').trim().toLowerCase().replace(/:\d+$/, '')
  return host === want
}

/** The sandbox a demo token belongs to, or null when the token is not a demo token. */
export function sandboxIdFromToken(secret: string | null): string | null {
  if (!secret) return null
  return DEMO_TOKEN_RE.exec(secret)?.[1] ?? null
}

/** The tighter of the asked-for and the demo limits. */
export function clampDemoLimits(limits: Partial<Record<keyof typeof DEMO_LIMITS, number>> | null | undefined): Record<keyof typeof DEMO_LIMITS, number> {
  const out = { ...DEMO_LIMITS } as Record<keyof typeof DEMO_LIMITS, number>
  for (const key of Object.keys(DEMO_LIMITS) as (keyof typeof DEMO_LIMITS)[]) {
    const asked = limits?.[key]
    if (typeof asked === 'number' && asked > 0) out[key] = Math.min(asked, DEMO_LIMITS[key])
  }
  return out
}

/** The sooner of the asked-for expiry and 24 hours from now. */
export function clampDemoExpiry(asked: string | null | undefined, now: Date): string {
  const cap = now.getTime() + DEMO_TOKEN_MAX_LIFE_MS
  const at = asked ? Date.parse(asked) : NaN
  return new Date(Number.isFinite(at) ? Math.min(at, cap) : cap).toISOString()
}
