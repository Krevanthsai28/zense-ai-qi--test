import axios from "axios";

export class PlaywrightMCPClient {
  async call(tool: string, payload?: any) {
    const response = await axios.post("http://localhost:4001/mcp", {
      tool,
      payload
    });
    return response.data;
  }
}