import express from "express";
import bodyParser from "body-parser";
import { handleTool } from "./tool-registry";

const app = express();
app.use(bodyParser.json());

app.post("/mcp", async (req, res) => {
  try {
    const { tool, payload } = req.body;
    const result = await handleTool(tool, payload);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.listen(4001, () => {
  console.log("MCP Server running on port 4001");
});