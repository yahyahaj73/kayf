import "express";

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth. */
      user?: {
        id: string;
        role: "owner" | "member";
        mustChangePassword: boolean;
        /** The login session («الجلسات») this request belongs to. */
        sessionId?: string;
      };
    }
  }
}

export {};
