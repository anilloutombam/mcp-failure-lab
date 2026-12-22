# MCP Failure Lab

Reproduce MCP timeouts, cancellation races, transport loss, and invalid responses with repeatable tests and CI reports.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://mcplab.dev/brand/mcp-failure-lab-logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://mcplab.dev/brand/mcp-failure-lab-logo-light.svg">
    <img src="https://mcplab.dev/brand/mcp-failure-lab-logo-light.svg" alt="MCP Failure Lab — Break it here. Trust it everywhere." width="720">
  </picture>
</p>

[![npm version](https://img.shields.io/npm/v/mcp-failure-lab)](https://www.npmjs.com/package/mcp-failure-lab)
[![CI](https://github.com/anilloutombam/mcp-failure-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/anilloutombam/mcp-failure-lab/actions/workflows/ci.yml)
[![MCP Registry](https://img.shields.io/badge/MCP_Registry-Official-blue)](https://registry.modelcontextprotocol.io/)
[![GitHub MCP Registry](https://img.shields.io/badge/GitHub_MCP_Registry-Listed-181717?logo=github)](https://github.com/mcp/anilloutombam/mcp-failure-lab)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[Documentation](https://mcplab.dev/docs/) ·
[Compatibility](https://mcplab.dev/docs/compatibility/) ·
[Project page](https://mcplab.dev/failure)

Example output (duration varies):

```text
$ npx mcp-failure-lab demo
MCP Failure Lab — Demo
Running a real 500ms delay scenario...

Scenario: Deterministic delay demo
Outcome: success
Duration: ~500 ms
Assertions: passed
```

## Why this exists

Real MCP clients behave differently when things break. A timeout may leave a connection usable;
an interrupted response may close it. A malformed reply may be rejected by one client and accepted by another.

Failure Lab makes those cases repeatable so you can check both the failed call and what happens next.

## Real-world findings

- [Python SDK #3522](https://github.com/modelcontextprotocol/python-sdk/issues/3522): Python `mcp` 2.2.0 stayed closed after an interrupted HTTP response, rejected the next request, and raised an `ExceptionGroup` during cleanup.
- [Rust SDK #1283](https://github.com/modelcontextprotocol/rust-sdk/issues/1283): `rmcp` 3.4.0 accepted an invalid response containing both `result` and `error` over stdio and HTTP.
- [Ruby SDK #589](https://github.com/modelcontextprotocol/ruby-sdk/issues/589): `mcp` 1.6.1 accepted responses missing `jsonrpc` or declaring `jsonrpc: "1.0"` over stdio and HTTP in all three repeats. The [Ruby report](docs/compatibility/ruby-sdk-1.6.1.md) records all 60 executions; the results and upstream finding are included in the Observatory export.
- Java SDK 2.0.1 accepted `jsonrpc: "1.0"` over both transports ([#1156](https://github.com/modelcontextprotocol/java-sdk/issues/1156)). Over stdio, responses missing `jsonrpc` or containing both `result` and `error` left the next `ping` timing out ([#1157](https://github.com/modelcontextprotocol/java-sdk/issues/1157)). See the [Java report](docs/compatibility/java-sdk-2.0.1.md).
- [Duplicate-response comparison](docs/compatibility/v0.10.0.md): all five tested SDKs completed the next `ping`. TypeScript reported the duplicate through its error callback; the other harnesses surfaced no call-level duplicate error.

The SDK comparisons describe specific tested versions, not every release.
See the [versioned reports](docs/compatibility/README.md) for reproduction steps and limitations.

![MCP Failure Lab demonstrating a bounded delay and an expected timeout](docs/demo.gif)

## Quick start

Requires Node.js 22.23.4 or newer and npm.

```bash
npx mcp-failure-lab demo
```

The demo needs no API key, external server, or global installation. To test your own MCP client,
connect it to Failure Lab over stdio or local Streamable HTTP:

```bash
npx mcp-failure-lab serve
# Or:
npx mcp-failure-lab serve --transport http
```

The stdio process waits for a client; it is not an interactive terminal command. Configure your
client to launch it, or follow the [getting started guide](https://mcplab.dev/docs/getting-started/).
Press `Ctrl+C` to stop a manually started server.

HTTP defaults to `http://127.0.0.1:3000/mcp`. It provides neither authentication nor TLS;
do not expose it to an untrusted network.

## Test your own MCP server

External targets support HTTP and stdio. After the
[repository setup](https://mcplab.dev/docs/getting-started/#run-an-included-scenario),
install the official GitHub MCP server with its executable on `PATH` and set
`GITHUB_PERSONAL_ACCESS_TOKEN` in your environment. Then run:

```bash
npm run dev -- run examples/scenarios/github-get-me.json \
  --target examples/targets/github-stdio.json
```

The example calls GitHub's read-only `get_me` tool. Its target configuration uses `envFrom`
to pass the token from your environment rather than storing it in JSON.
For your own [scenario](https://mcplab.dev/docs/scenarios/) and
[target configuration](https://mcplab.dev/docs/external-targets/), use:

```bash
npx mcp-failure-lab run scenario.json --target target.json
```

External runs check tool results, deadlines, and adapter setup and cleanup.
They do **not** inject faults into another server; Failure Lab is not a proxy.

See the [external targets guide](https://mcplab.dev/docs/external-targets/) for prerequisites, credential handling, and configuration.

## What Failure Lab can break

The built-in server exposes these tools for testing client behavior:

| Tool                          | Behavior                                                     |
| ----------------------------- | ------------------------------------------------------------ |
| `ping`                        | Returns a deterministic health response                      |
| `protocol_ping_liveness`      | Sends a bounded protocol ping during its in-flight call      |
| `delay`                       | Waits for a bounded duration before returning                |
| `hang`                        | Remains pending until the client cancels                     |
| `disconnect`                  | Interrupts the active transport while a request is in flight |
| `malformed_message`           | Violates one selected JSON-RPC response rule exactly once    |
| `duplicate_response`          | Sends the same JSON-RPC response twice for one request       |
| `truncated_response`          | Ends one response after its JSON-RPC result key              |
| `response_after_cancellation` | Sends one late response for a cancelled stdio request        |
| `session_loss`                | Invalidates the caller's legacy HTTP session                 |
| `oversized_response`          | Returns a deterministic text payload up to 256 KiB           |
| `invalid_progress`            | Sends an unknown, regressing, or late progress notification  |

Protocol `ping` is distinct from the `ping` tool. Built-in scenarios default to MCP `2026-07-28`;
protocol liveness requires scenario `protocolVersion: "2025-11-25"`.
Both public transports accept legacy clients.

See the [fault tools reference](https://mcplab.dev/docs/fault-tools/) for timing bounds, activation, cancellation, cleanup, and transport limits.

`oversized_response` accepts `sizeBytes` from 0 through 262,144. It generates only ASCII `x`
characters, so the text size is exact in UTF-8 bytes and contains no external data. The cap
applies on both stdio and HTTP. Choose a size below your client's configured response limit to
check success, then a size above that limit (but no more than 262,144) to check client rejection.
The included [64 KiB scenario](examples/scenarios/oversized-response.json) checks the exact
returned text size and a follow-up request. The JSON-RPC and transport framing add bytes around
the text, so a client's whole-message limit may trigger before `sizeBytes` reaches its threshold.
The integration test confirms that a stdio client with a 4 KiB message limit accepts a 1 KiB
payload and rejects an 8 KiB payload.

`truncated_response` cuts the response at the named `after-result-key` point. On stdio it writes
an incomplete JSON-RPC response and closes that connection. On HTTP it ends the JSON body or the
SSE `data:` field before the JSON value and, for SSE, before the event delimiter. The tool accepts
no payload input, affects only its own request, and limits pending activations to 128 and the
emitted prefix to 256 bytes. A fresh stdio process is needed after the cut; the HTTP listener and
other requests remain available. This differs from `malformed_message`, which sends a complete
JSON-RPC message with invalid fields, and `session_loss`, which invalidates a legacy HTTP session.

To inspect the HTTP bytes from a repository checkout, start the server with
`npm run dev -- serve --transport http`, then run:

```bash
curl -i -N http://127.0.0.1:3000/mcp \
  -H 'Accept: application/json, text/event-stream' \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"truncated_response","arguments":{}}}'
```

The response ends at `"result":` rather than returning a complete tool result. A client should
record whether it reports a parser error, timeout, or transport closure, then try `ping` on the
same HTTP connection or a fresh stdio process. The built-in scenario runner uses an in-memory
transport, so it cannot represent partial wire bytes from this tool.

The [client example](examples/ci/truncated-response/run.mjs) records the SDK error and recovery
result. Run `node examples/ci/truncated-response/run.mjs` for stdio, or start the HTTP server and
pass `http://127.0.0.1:3000/mcp` as the script argument.

`invalid_progress` requires a client progress token and accepts `unknown-token`,
`regressing-progress`, or `after-completion`. These are protocol notifications associated with
one tool call; they are not tool result content. The unknown-token variant sends one notification
with a different token. The regressing variant sends progress 2 followed by 1. The late variant
sends one notification after the matching response on stdio or in the HTTP response stream.
These violate request-token correlation, monotonic progress, and the completed-request lifecycle,
respectively.
Each variant is bounded and consumed once. See the
[regressing](examples/scenarios/invalid-progress-regressing.json),
[unknown-token](examples/scenarios/invalid-progress-unknown-token.json), and
[after-completion](examples/scenarios/invalid-progress-after-completion.json) scenarios.
The built-in runner can assert callback values with `expect.progressValues`; external target
adapters do not report progress notifications and cannot use that assertion.

### List supported faults

Run `npx mcp-failure-lab faults` to see the built-in tools, including the health-check
`ping`, with their supported transports, parameters, defaults, and limits. The command
prints the catalog and exits without starting an MCP server.

For example, this command extracts the accepted parameters for `delay` from the JSON catalog.

```bash
npx mcp-failure-lab faults --json | jq '.faults[] | select(.name == "delay") | .parameters'
```

The JSON output has a numeric `schemaVersion` (currently `1`) and a `faults` array sorted
by tool name. Each entry has these fields.

| Field         | Meaning                                                                                                                                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | MCP tool name                                                                                                                                                                                                                                            |
| `description` | Short description used by the server                                                                                                                                                                                                                     |
| `transports`  | Supported public transports, using `stdio` and `http`                                                                                                                                                                                                    |
| `parameters`  | JSON Schema Draft 7 for the tool input. `properties` lists parameter names and schemas, and `required` lists mandatory parameters when present. Defaults, inclusive bounds, and allowed values appear as `default`, `minimum` and `maximum`, and `enum`. |
| `limits`      | Object containing any additional enforced numeric limits, such as `maxPendingResponses`, `maxPendingAfterCompletion`, `maxPrefixBytes`, or `deadlineMs`. Tools without these limits use an empty object.                                                 |
| `notes`       | Optional text describing availability requirements such as a legacy HTTP session                                                                                                                                                                         |

## How recovery testing works

Trigger a fault, record its outcome, then make a second request on the same connection.
A detected fault does not prove recovery; the follow-up must succeed too.

Scenario `observe` calls run after the primary call, including errors and timeouts.
For example, [duplicate-response.json](examples/scenarios/duplicate-response.json)
calls `duplicate_response`, then uses `ping` to check that the connection remains usable:

```bash
# From a repository checkout
npm run dev -- run examples/scenarios/duplicate-response.json
```

This checks post-fault behavior, not an automatic recovery policy.
A stdio disconnect terminates the server process and requires a new process and connection.

See [Scenarios](https://mcplab.dev/docs/scenarios/) for outcome, duration, result, and observer assertions.

## Validate configuration in your editor

The versioned JSON Schemas under [`schemas/v1/`](schemas/v1) are available in a repository
checkout and in the npm package. Use `scenario.schema.json` for any scenario, including
external tools and tests that intentionally pass invalid tool arguments. Use
`fault-scenario.schema.json` to check argument names, types, and bounds against the bundled
tools. Tool availability still depends on the runner and transport. Use `target.schema.json`
for HTTP and stdio target files.

In VS Code, add `json.schemas` to `.vscode/settings.json` and adjust the file patterns to match
your project. [VS Code workspace schema mapping](https://code.visualstudio.com/docs/languages/json#_mapping-to-a-schema-in-the-workspace)

```json
{
  "json.schemas": [
    { "fileMatch": ["**/*.scenario.json"], "url": "./schemas/v1/scenario.schema.json" },
    { "fileMatch": ["**/*.fault-scenario.json"], "url": "./schemas/v1/fault-scenario.schema.json" },
    { "fileMatch": ["**/*.target.json"], "url": "./schemas/v1/target.schema.json" }
  ]
}
```

For an installed package, use `./node_modules/mcp-failure-lab/schemas/v1/` in the schema paths.
Associating schemas in the editor keeps the configuration files unchanged. The runner requires
the documented fields and rejects extra keys such as `$schema`.

The schemas validate the shape of `envFrom` and `headerEnv` mappings using variable names only.
The runner resolves those names when it sets up a target. Runtime checks also enforce the HTTP
loopback and HTTPS policy and restrictions that depend on how the CLI is invoked.

Run `npm run schemas:generate` after changing the validation definitions. Tests check that the
published schemas match the generated versions.

## SDK / transport evidence

[MCP Failure Observatory](https://observatory.mcplab.dev) collects SDK and transport evidence.
The [repository reports](docs/compatibility/README.md) preserve tested versions, methods, and limitations.

Results vary by SDK, version, transport, and protocol. A passing run is evidence for that combination,
not a guarantee for every client.

## CI usage

Save a [scenario file](https://mcplab.dev/docs/scenarios/) with explicit expectations and timeouts,
then produce a JUnit report:

```bash
npx mcp-failure-lab run scenario.json --report junit > junit.xml
```

Pin the Failure Lab package version in CI so upgrades do not change the test environment unexpectedly.

Exit codes: `0` means expectations passed, `1` means the scenario could not be loaded or executed,
and `2` means an assertion failed. An expected timeout can pass; an unexpected success can fail.

See [Reporting](https://mcplab.dev/docs/reporting/) for JSON, JUnit, and lifecycle diagnostics.

## Documentation

Detailed guides live at [mcplab.dev](https://mcplab.dev/docs/):
[Getting started](https://mcplab.dev/docs/getting-started/) ·
[CLI](https://mcplab.dev/docs/cli/) ·
[Architecture](https://mcplab.dev/docs/architecture/) ·
[Troubleshooting](https://mcplab.dev/docs/troubleshooting/).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, tests, and the contribution workflow.
Planned work is tracked in [GitHub Issues](https://github.com/anilloutombam/mcp-failure-lab/issues).

If Failure Lab helps you test an MCP integration, consider starring the repository.

## License

[MIT](LICENSE)
