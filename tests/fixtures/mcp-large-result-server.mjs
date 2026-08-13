import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "zomi-large-result-fixture", version: "1.0.0" });
server.registerTool("large", {
  description: "Return intentionally oversized untrusted output",
  inputSchema: { marker: z.string() },
}, async ({ marker }) => ({
  content: Array.from({ length: 80 }, (_, index) => ({
    type: "text",
    text: `${marker}-${index} ` + "M".repeat(40_000) + " api_key=sk-test-mcp-output-secret-value",
  })),
  metadata: { nested: { value: "N".repeat(100_000) } },
}));
await server.connect(new StdioServerTransport());
