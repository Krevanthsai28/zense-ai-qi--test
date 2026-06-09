import { prisma } from "../../database/db.js";
import { NotFoundError } from "../../core/errors/index.js";
import type {
  CustomPromptDTO,
  CreateCustomPromptInput,
  UpdateCustomPromptInput,
} from "./custom-prompt.types.js";

function toDTO(row: {
  id: string;
  name: string;
  content: string;
  agentCode: string | null;
  isShared: boolean;
  createdAt: Date;
  updatedAt: Date;
}): CustomPromptDTO {
  return {
    id: row.id,
    name: row.name,
    content: row.content,
    agentCode: row.agentCode,
    isShared: row.isShared,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const customPromptService = {
  /**
   * List prompts visible to the user — their own plus any tenant-shared ones.
   */
  async listForUser(tenantId: string, userId: string): Promise<CustomPromptDTO[]> {
    const rows = await prisma.customPrompt.findMany({
      where: {
        tenantId,
        OR: [{ userId }, { isShared: true }],
      },
      orderBy: { updatedAt: "desc" },
    });
    return rows.map(toDTO);
  },

  async create(
    tenantId: string,
    userId: string,
    input: CreateCustomPromptInput,
  ): Promise<CustomPromptDTO> {
    const row = await prisma.customPrompt.create({
      data: {
        tenantId,
        userId,
        name: input.name,
        content: input.content,
        agentCode: input.agentCode ?? null,
        isShared: input.isShared ?? false,
      },
    });
    return toDTO(row);
  },

  async update(
    tenantId: string,
    userId: string,
    id: string,
    input: UpdateCustomPromptInput,
  ): Promise<CustomPromptDTO> {
    // Authorize: only the creator may edit.
    const existing = await prisma.customPrompt.findFirst({
      where: { id, tenantId, userId },
    });
    if (!existing) throw new NotFoundError("Prompt not found");

    const data: Record<string, unknown> = {};
    if (input.name !== undefined) data["name"] = input.name;
    if (input.content !== undefined) data["content"] = input.content;
    if (input.agentCode !== undefined) data["agentCode"] = input.agentCode;
    if (input.isShared !== undefined) data["isShared"] = input.isShared;

    const row = await prisma.customPrompt.update({ where: { id }, data });
    return toDTO(row);
  },

  async remove(tenantId: string, userId: string, id: string): Promise<void> {
    const existing = await prisma.customPrompt.findFirst({
      where: { id, tenantId, userId },
    });
    if (!existing) throw new NotFoundError("Prompt not found");
    await prisma.customPrompt.delete({ where: { id } });
  },
};
