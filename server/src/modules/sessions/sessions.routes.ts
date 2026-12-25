import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth } from "../../middleware/auth";
import * as sessions from "./sessions.service";

/** «الجلسات»: every device signed in to this account. */
export const sessionsRouter = Router();
sessionsRouter.use(requireAuth);

sessionsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(await sessions.listSessions(req.user!.id, req.user!.sessionId));
  }),
);

sessionsRouter.post(
  "/end-others",
  asyncHandler(async (req, res) => {
    res.json(
      await sessions.endOtherSessions(req.user!.id, req.user!.sessionId),
    );
  }),
);

sessionsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    await sessions.endSession(req.user!.id, id, req.user!.sessionId);
    res.status(204).end();
  }),
);
