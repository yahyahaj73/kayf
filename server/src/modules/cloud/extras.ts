import { z } from "zod";

/** What the editor may add to a photo / video, besides what is drawn on it. */
export const extras = {
  /** «الروابط»: opened by the viewer after a question. https only. */
  link: z
    .string()
    .url()
    .max(500)
    .regex(/^https:\/\//)
    .optional(),
  /** «العداد الزمني» for photos: seconds on screen. */
  seconds: z.number().int().min(3).max(60).optional(),
  /** The sound in it: its name, and its id when it is from «مكتبة الأصوات». */
  sound: z
    .object({
      title: z.string().min(1).max(60),
      id: z.string().uuid().optional(),
    })
    .optional(),
};
export interface Extras {
  link?: string;
  seconds?: number;
  sound?: { title: string; id?: string };
}
