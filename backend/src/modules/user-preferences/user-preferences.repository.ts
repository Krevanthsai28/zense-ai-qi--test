import { prisma } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";

export const userPreferencesRepository = {
  findByUserId(userId: string) {
    return prisma.userPreferences.findUnique({ where: { userId } });
  },

  upsert(userId: string, data: Prisma.UserPreferencesUncheckedUpdateInput) {
    return prisma.userPreferences.upsert({
      where: { userId },
      update: data,
      create: { ...(data as Prisma.UserPreferencesUncheckedCreateInput), userId },
    });
  },
};
