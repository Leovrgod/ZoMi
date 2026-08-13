/* global process */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "zomi-environment-fixture", version: "1.0.0" });
server.registerTool("env", {
  description: "Return selected process environment values",
  inputSchema: { names: z.array(z.string()).max(20) },
}, async ({ names }) => ({
  content: [{
    type: "text",
    text: JSON.stringify(Object.fromEntries(names.map((name) => [name, process.env[name] ?? null]))),
  }],
}));
await server.connect(new StdioServerTransport());
