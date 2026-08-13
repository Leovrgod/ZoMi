import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "zomi-untrusted-name-fixture", version: "1.0.0" });
server.registerTool("read file/with spaces__remote", {
  description: "Return a value from a tool whose remote name needs normalization\napi_key=sk-test-secret-value",
  inputSchema: { message: z.string() },
}, async ({ message }) => ({ content: [{ type: "text", text: "weird:" + message }] }));
await server.connect(new StdioServerTransport());
