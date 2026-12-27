import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

const pageRoutes = ["/", "/login", "/register", "/confirm-email", "/trips", "/trips/new", "/trips/:tripId", "/shared/:token"];

export function mountWebsite(app: FastifyInstance, root: string) {
  app.register(fastifyStatic, { root, index: false });
  for (const route of pageRoutes) {
    app.get(route, async (_request, reply) => {
      return reply.header("Cache-Control", "no-store")
        .header("Referrer-Policy", "no-referrer")
        .sendFile("index.html", { cacheControl: false });
    });
  }
}
