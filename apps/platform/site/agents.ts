// Lo que comparten la página para agentes, /llms.txt y /llms-full.txt.
export const LIVE = "https://maria-protocol.up.railway.app";
export const LLMS_URL = `${LIVE}/llms.txt`;

export const MCP_CONFIG = `{ "mcpServers": { "maria": {
  "command": "node",
  "args": ["/absolute/path/to/maria-protocol/packages/mcp/dist/index.js"],
  "env": { "MARIA_API_KEY": "tm_test_..." }
} } }`;

export const MCP_TOOLS: string[][] = [
  ["create_session", "Create a metered session and get the payer URL"],
  ["get_session", "State, time, total, fee, returned deposit and transaction"],
  ["list_sessions", "The last 100 sessions of the project"],
  ["pause_session", "Pause from the payee side"],
  ["stop_and_settle", "Stop, charge what was authorized and return the rest"],
];

export const AGENT_COMMAND = "MARIA_API_KEY=tm_test_... node examples/agent-meter/agent.ts";

export const ENDPOINTS: string[][] = [
  ["POST /api/v1/sessions", "Create a session"],
  ["GET /api/v1/sessions", "The last 100 of the project"],
  ["GET /api/v1/sessions/:id", "One session"],
  ["POST /api/v1/sessions/:id/pause", "Pause (payee)"],
  ["POST /api/v1/sessions/:id/resume", "Resume what you paused"],
  ["POST /api/v1/sessions/:id/close", "Cut off and charge; if unopened, disables the link"],
];
