/**
 * Cloudflare Worker entrypoint for Gohyred.
 * Provides health check and edge routing for Cloudflare Workers deployment.
 */
export interface Env {
  // Environment variables and bindings (KV, D1, Hyperdrive, etc.)
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" || url.pathname === "/api/health") {
      return new Response(
        JSON.stringify({
          status: "healthy",
          service: "gohyred-worker",
          timestamp: new Date().toISOString(),
        }),
        {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
          },
        }
      );
    }

    return new Response(
      JSON.stringify({
        message: "Gohyred Cloudflare Worker operational",
        timestamp: new Date().toISOString(),
      }),
      {
        headers: {
          "content-type": "application/json; charset=utf-8",
        },
      }
    );
  },
};
