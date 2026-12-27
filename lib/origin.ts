export function appOrigin() {
  const configured = process.env.BETTER_AUTH_URL;
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return new URL(configured || (productionHost ? `https://${productionHost}` : "http://localhost:3000")).origin;
}
