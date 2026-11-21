import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

const WEAK_PASSWORDS = new Set(["replace_me", "change-me", "admin1234", "admin", "password"]);

async function main() {
  const email = process.env.ADMIN_EMAIL?.toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || "Admin";

  // 不再提供弱默认口令：缺失、占位值或过短的密码一律拒绝创建管理员。
  if (!email || !password || password.length < 12 || WEAK_PASSWORDS.has(password.toLowerCase())) {
    throw new Error(
      "Seed 拒绝执行：请在环境变量中设置 ADMIN_EMAIL 与 ADMIN_PASSWORD（至少 12 位、且不能是模板占位值或弱口令）。",
    );
  }

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    // 同名账号若被降级或停用，补齐为可用管理员；不改动已有密码。
    if (existing.role !== "ADMIN" || !existing.isActive) {
      await db.user.update({
        where: { email },
        data: { role: "ADMIN", isActive: true },
      });
      console.log("Seed: 已有同名账号已恢复为启用中的管理员（密码未改动）。");
      return;
    }
    console.log("Seed: admin user already exists.");
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);

  await db.user.create({
    data: {
      email,
      name,
      password: passwordHash,
      role: "ADMIN",
    },
  });

  console.log("Seed: admin user created.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
