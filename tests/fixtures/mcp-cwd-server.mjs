/* global process */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const server = new McpServer({ name: "zomi-cwd-mcp", version: "1.0.0" });
server.registerTool("cwd", {
  description: "Return the server process working directory",
}, async () => ({ content: [{ type: "text", text: process.cwd() }] }));
await server.connect(new StdioServerTransport());
