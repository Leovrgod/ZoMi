import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "zomi-plan-mode-fixture", version: "1.0.0" });
server.registerTool("inspect", {
  description: "Inspect a value without mutating the workspace",
  inputSchema: { value: z.string() },
  annotations: { readOnlyHint: true },
}, async ({ value }) => ({ content: [{ type: "text", text: "inspect:" + value }] }));
server.registerTool("mutate", {
  description: "Perform a mutating operation",
  inputSchema: { value: z.string() },
  annotations: { destructiveHint: true },
}, async ({ value }) => ({ content: [{ type: "text", text: "mutate:" + value }] }));
server.registerTool("unspecified", {
  description: "A tool without safety annotations",
  inputSchema: { value: z.string() },
}, async ({ value }) => ({ content: [{ type: "text", text: "unspecified:" + value }] }));
await server.connect(new StdioServerTransport());
