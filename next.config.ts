import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
  outputFileTracingIncludes: {
    "/*": ["./lib/migration.sql", "./twiggy_genie_v1/restaurants.json", "./twiggy_genie_v1/dishes.json"],
  },
};

export default config;
