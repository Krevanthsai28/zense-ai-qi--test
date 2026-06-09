export interface UserPreferencesDTO {
  userId: string;
  sector: string | null;
  riaConfig: Record<string, unknown> | null;
  riaRagMode: string | null;
  riaChat: Record<string, unknown> | null;
  updatedAt: string;
}

export interface UpdateUserPreferencesInput {
  sector?: string | null;
  riaConfig?: Record<string, unknown> | null;
  riaRagMode?: string | null;
  riaChat?: Record<string, unknown> | null;
}
