import type { AssetFetcher } from "@/worker/http/bindings";
import type { Hono } from "hono";

import { getFilteredPlaces } from "@/features/places/queries";
import { isWorkerMockDataEnabled, type WorkerDatabaseBindings } from "@/worker/db";
import { listSitemapPlaces } from "@/worker/places/sitemap-repository";
import { createWorkerErrorResponse } from "@/worker/http/errors";
import { applySecurityHeaders } from "@/worker/http/security-headers";

type StaticBindings = WorkerDatabaseBindings & {
  ASSETS: AssetFetcher;
  SITE_URL?: string;
};

type StaticRouteDependencies = {
  getOrigin(request: Request, siteUrl?: string): string;
};

function textResponse(
  body: string,
  contentType: string,
  headers: Record<string, string> = {},
) {
  return new Response(body, {
    headers: {
      ...headers,
      "content-type": contentType,
    },
  });
}

export function registerStaticRoutes(
  app: Hono<{ Bindings: StaticBindings; Variables: { requestId: string } }>,
  dependencies: StaticRouteDependencies,
) {
  app.get("/robots.txt", (c) => {
    const origin = dependencies.getOrigin(c.req.raw, c.env.SITE_URL);

    return textResponse(
      [
        "User-agent: *",
        "Allow: /",
        `Sitemap: ${origin}/sitemap.xml`,
        "",
      ].join("\n"),
      "text/plain; charset=utf-8",
    );
  });

  app.get("/manifest.webmanifest", () =>
    new Response(
      JSON.stringify({
        name: "알뜰맵",
        short_name: "알뜰맵",
        description: "가격이 보이는 동네 지도",
        start_url: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
        ],
        lang: "ko",
      }),
      {
        headers: {
          "content-type": "application/manifest+json; charset=utf-8",
        },
      },
    ),
  );

  app.get("/sitemap.xml", async (c) => {
    const origin = dependencies.getOrigin(c.req.raw, c.env.SITE_URL);
    const staticPaths = ["/", "/submit", "/report", "/login", "/signup"];
    const placeEntries = isWorkerMockDataEnabled(c.env)
      ? getFilteredPlaces()
          .slice(0, 120)
          .map((place) => ({ slug: place.id, updatedAt: null }))
      : await listSitemapPlaces(c.env);
    const entries = [
      ...staticPaths.map((path) => ({ path, updatedAt: null })),
      ...placeEntries.map((place) => ({
        path: `/place/${encodeURIComponent(place.slug)}`,
        updatedAt: place.updatedAt,
      })),
    ];
    const urls = entries
      .map(
        ({ path, updatedAt }) => `
  <url>
    <loc>${origin}${path}</loc>${
      updatedAt ? `\n    <lastmod>${updatedAt.toISOString()}</lastmod>` : ""
    }
  </url>`,
      )
      .join("");

    return textResponse(
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}
</urlset>
`,
      "application/xml; charset=utf-8",
      { "cache-control": "public, max-age=3600" },
    );
  });

  app.all("/api/*", (c) =>
    createWorkerErrorResponse({
      status: 404,
      code: "NOT_FOUND",
      message: "없는 API 경로입니다.",
      requestId: c.get("requestId"),
      headers: { "cache-control": "no-store, max-age=0" },
    }),
  );

  app.notFound(async (c) =>
    applySecurityHeaders(await c.env.ASSETS.fetch(c.req.raw), c.req.raw),
  );
}
