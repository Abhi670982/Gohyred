import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Prefer DIRECT_URL (direct port 5432) for Prisma Migrate / DDL operations
    url: process.env["DIRECT_URL"] || process.env["DATABASE_URL"]!,
  },
});
