import { demoAgentConfigured, demoAgentOrigin } from '../../../../services/demo-agent'
import { agentGatewayEnabled } from '../../../../utils/agent'
import { agentsPaused, listAgentTokens } from '../../../../services/agent/tokens'
import { defineApi, requireActor } from '../../../../utils/api'

export default defineApi((event, ctx) => ({
  tokens: listAgentTokens(ctx, requireActor(event)),
  gatewayEnabled: agentGatewayEnabled(),
  // Where an MCP client connects. On the public demo this is the private (tailnet-only) door, not this page's origin.
  agentOrigin: demoAgentOrigin(),
  privateDoor: demoAgentConfigured(),
  allPaused: agentsPaused(ctx),
}))
