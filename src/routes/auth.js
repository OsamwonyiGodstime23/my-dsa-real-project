import { requireUser } from "../http/guards.js";

export function registerAuthRoutes(router, authService) {
  router.post("/api/auth/signup", async ({ body }) => ({
    status: 201,
    body: await authService.signup(body)
  }));

  router.post("/api/auth/login", async ({ body }) => ({
    status: 200,
    body: await authService.login(body)
  }));

  router.get("/api/auth/me", async ({ request }) => {
    const user = requireUser(request, authService.verifyAccessToken);
    return {
      status: 200,
      body: await authService.getCurrentUser(user.id)
    };
  });
}
