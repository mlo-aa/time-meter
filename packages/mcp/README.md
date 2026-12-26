# Maria Protocol MCP server

AI agents and apps create, monitor, pause and settle meters through the REST API or MCP. A person authorizes the spending cap once, in the browser, with a passkey or Varial, and starts the meter.

A small stdio [MCP](https://modelcontextprotocol.io) server over the Maria REST API (`/api/v1`).
Stellar Testnet only.

Build it once from the repository root (`npm install --ignore-scripts && npm run build`), then add this
to `claude_desktop_config.json` (Claude Desktop) or `.cursor/mcp.json` (Cursor):

```json
{ "mcpServers": { "maria": {
  "command": "node",
  "args": ["/absolute/path/to/maria-protocol/packages/mcp/dist/index.js"],
  "env": { "MARIA_API_KEY": "tm_test_..." }
} } }
```

| Variable | Default |
|---|---|
| `MARIA_API_KEY` | required; create it at `/dashboard/` |
| `MARIA_API_URL` | `https://maria-protocol.up.railway.app` |

Tools: `create_session`, `get_session`, `list_sessions`, `pause_session`, `stop_and_settle`.

The server only acts for the payee. The payer opens the session URL in a browser and sets aside the
deposit with a passkey: no tool can spend anyone's money.
