import type { Hono } from "hono";

import { z } from "zod";

import { reportModerationSchema } from "@/features/reports/schema";
import { DomainError } from "@/worker/http/api-error";
import {
  getAdminQueuePagination,
  requireAdminSession,
  type AdminBindings,
  type AdminRouteDependencies,
  type AdminVariables,
} from "@/worker/routes/admin-support";
import { getAdminService } from "@/worker/services/admin-service";

const reportStatusSchema = z
  .enum(["open", "reviewing", "resolved", "dismissed"])
  .optional();

export function registerAdminReportRoutes(
  app: Hono<{
    Bindings: AdminBindings;
    Variables: AdminVariables;
  }>,
  dependencies: AdminRouteDependencies,
) {
  app.get("/api/admin/reports", async (c) => {
    await requireAdminSession(c.req.raw, c.env);

    const status = reportStatusSchema.safeParse(c.req.query("status"));

    if (!status.success) {
      throw new DomainError("VALIDATION_FAILED", "신고 상태 조건이 올바르지 않습니다.");
    }

    const result = await getAdminService(c.env).listReports({
      ...getAdminQueuePagination(c.req.raw),
      status: status.data,
    });

    return c.json(
      {
        items: result.items,
        count: result.count,
        returnedCount: result.items.length,
        truncated: result.items.length < result.count,
        page: result.page,
        limit: result.limit,
        statusCounts: result.statusCounts,
        source: result.source,
        mock: result.source === "mock",
      },
      200,
      dependencies.noStoreHeaders,
    );
  });

  app.patch("/api/admin/reports/:id", async (c) => {
    const admin = await requireAdminSession(c.req.raw, c.env);
    const parsed = reportModerationSchema.safeParse(
      await c.req.json().catch(() => null),
    );

    if (!parsed.success) {
      throw new DomainError(
        "VALIDATION_FAILED",
        "신고 상태 검증에 실패했습니다.",
        parsed.error.flatten(),
      );
    }

    const result = await getAdminService(c.env).updateReport(
      c.req.param("id"),
      parsed.data,
      admin,
    );

    return c.json(result, 200, dependencies.noStoreHeaders);
  });
}
