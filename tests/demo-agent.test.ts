// Pure parts of the demo agent door (ADR 0023).
import { afterEach, describe, expect, it } from 'vitest'
import { clampDemoExpiry, clampDemoLimits, demoAgentConfigured, isDemoAgentRequest, sandboxIdFromToken } from '../server/services/demo-agent'
import { demoMutationRefusal } from '../server/services/demo-locks'

const saved = { ...process.env }
afterEach(() => {
  for (const key of ['SITEBUILDER_DEMO_MODE', 'SITEBUILDER_AGENT_GATEWAY', 'SITEBUILDER_DEMO_AGENT_HOST']) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

const id = 'a'.repeat(32)

describe('demo agent door', () => {
  it('reads the sandbox id only from a well-formed demo token', () => {
    expect(sandboxIdFromToken(`sbt_d${id}_${'x'.repeat(43)}`)).toBe(id)
    expect(sandboxIdFromToken(`sbt_d${id}_short`)).toBeNull()
    expect(sandboxIdFromToken(`sbt_d${'A'.repeat(32)}_${'x'.repeat(43)}`)).toBeNull()
    expect(sandboxIdFromToken(`sbt_d../golden${'a'.repeat(23)}_${'x'.repeat(43)}`)).toBeNull()
    expect(sandboxIdFromToken(`sbt_${'x'.repeat(43)}`)).toBeNull()
    expect(sandboxIdFromToken(null)).toBeNull()
  })

  it('opens only on the exact private Host, only in demo mode with the gateway on', () => {
    process.env.SITEBUILDER_DEMO_MODE = '1'
    process.env.SITEBUILDER_AGENT_GATEWAY = '1'
    process.env.SITEBUILDER_DEMO_AGENT_HOST = 'demo-agent.internal'
    expect(demoAgentConfigured()).toBe(true)
    expect(isDemoAgentRequest('demo-agent.internal')).toBe(true)
    expect(isDemoAgentRequest('Demo-Agent.Internal:8086')).toBe(true)
    expect(isDemoAgentRequest('demo-admin.skewstone.com')).toBe(false)
    expect(isDemoAgentRequest('demo-agent.internal.evil.example')).toBe(false)
    expect(isDemoAgentRequest(undefined)).toBe(false)
    process.env.SITEBUILDER_AGENT_GATEWAY = '0'
    expect(isDemoAgentRequest('demo-agent.internal')).toBe(false)
    expect(demoAgentConfigured()).toBe(false)
  })

  it('keeps token changes locked unless the door is configured, and webhooks always', () => {
    process.env.SITEBUILDER_DEMO_MODE = '1'
    process.env.SITEBUILDER_AGENT_GATEWAY = '1'
    delete process.env.SITEBUILDER_DEMO_AGENT_HOST
    expect(demoMutationRefusal('POST', '/api/v1/agent/tokens')).toMatch(/turned off/)
    process.env.SITEBUILDER_DEMO_AGENT_HOST = 'demo-agent.internal'
    expect(demoMutationRefusal('POST', '/api/v1/agent/tokens')).toBeNull()
    expect(demoMutationRefusal('DELETE', '/api/v1/agent/tokens/agt_1')).toBeNull()
    expect(demoMutationRefusal('PUT', '/api/v1/agent/webhook')).toMatch(/turned off/)
  })

  it('caps limits and expiry', () => {
    expect(clampDemoLimits({ readPerMinute: 5000, writePerMinute: 5 })).toEqual({ readPerMinute: 60, writePerMinute: 5, publishPerHour: 10, publishPerDay: 20 })
    expect(clampDemoLimits(undefined)).toEqual({ readPerMinute: 60, writePerMinute: 20, publishPerHour: 10, publishPerDay: 20 })
    const now = new Date('2026-12-03T00:00:00Z')
    expect(clampDemoExpiry(null, now)).toBe('2026-12-04T00:00:00.000Z')
    expect(clampDemoExpiry('2027-01-01T00:00:00Z', now)).toBe('2026-12-04T00:00:00.000Z')
    expect(clampDemoExpiry('2026-12-03T06:00:00Z', now)).toBe('2026-12-03T06:00:00.000Z')
  })
})
