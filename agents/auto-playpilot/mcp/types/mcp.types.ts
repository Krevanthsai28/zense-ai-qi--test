export interface MCPRequest {
  tool: string;
  payload?: any;
}

export interface MCPResponse {
  success: boolean;
  data?: any;
  error?: string;
}