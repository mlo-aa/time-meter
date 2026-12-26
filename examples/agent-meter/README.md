# Agent pay-per-minute

AI agents and apps create, monitor, pause and settle meters through the REST API or MCP. A person authorizes the spending cap once, in the browser, with a passkey or Varial, and starts the meter. This script never pays on its own.

The agent opens a session with 10-second intervals through `/api/v1`, watches the
intervals run, settles and prints the receipt. Stellar Testnet, test money only.

1. Create a project and an API key at https://maria-protocol.up.railway.app/dashboard/.
2. From the repository root (Node 22.23.4 or newer, nothing to install):

```bash
MARIA_API_KEY=tm_test_... node examples/agent-meter/agent.ts
```

3. Open the printed payer URL, create a passkey wallet, press **Get test USDC**, **Deposit** and **Start**.
4. After 30 s of metered time (`RUN_SECONDS`) the script settles and prints the receipt, the returned
   deposit and the transaction link.

The script acts for the payee only. The payer approves the deposit in the browser; the API key cannot
spend the payer's money. `RATE` and `MARIA_API_URL` can be changed with environment variables.
