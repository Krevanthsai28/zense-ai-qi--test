import { userPreferencesRepository } from "./user-preferences.repository.js";
import type {
  UpdateUserPreferencesInput,
  UserPreferencesDTO,
} from "./user-preferences.types.js";

const EMPTY: Omit<UserPreferencesDTO, "userId" | "updatedAt"> = {
  sector: null,
  riaConfig: null,
  riaRagMode: null,
  riaChat: null,
};

function toDTO(
  row: {
    userId: string;
    sector: string | null;
    riaConfig: unknown;
    riaRagMode: string | null;
    riaChat: unknown;
    updatedAt: Date;
  } | null,
  userId: string,
): UserPreferencesDTO {
  if (!row) {
    return {
      userId,
      ...EMPTY,
      updatedAt: new Date(0).toISOString(),
    };
  }
  return {
    userId: row.userId,
    sector: row.sector,
    riaConfig: (row.riaConfig as Record<string, unknown> | null) ?? null,
    riaRagMode: row.riaRagMode,
    riaChat: (row.riaChat as Record<string, unknown> | null) ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const userPreferencesService = {
  async get(userId: string): Promise<UserPreferencesDTO> {
    const row = await userPreferencesRepository.findByUserId(userId);
    return toDTO(row, userId);
  },

  async update(
    userId: string,
    input: UpdateUserPreferencesInput,
  ): Promise<UserPreferencesDTO> {
    // Pass only the fields the caller actually supplied so undefined ones
    // don't clobber existing values with null.
    const data: Record<string, unknown> = {};
    if (input.sector !== undefined) data["sector"] = input.sector;
    if (input.riaConfig !== undefined) data["riaConfig"] = input.riaConfig;
    if (input.riaRagMode !== undefined) data["riaRagMode"] = input.riaRagMode;
    if (input.riaChat !== undefined) data["riaChat"] = input.riaChat;
    const row = await userPreferencesRepository.upsert(userId, data);
    return toDTO(row, userId);
  },
};
