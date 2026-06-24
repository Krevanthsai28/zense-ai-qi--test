export interface CustomPromptDTO {
  id: string;
  name: string;
  content: string;
  agentCode: string | null;
  isShared: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomPromptInput {
  name: string;
  content: string;
  agentCode?: string | null;
  isShared?: boolean;
}

export type UpdateCustomPromptInput = Partial<CreateCustomPromptInput>;
