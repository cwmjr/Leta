// Validates a layout coming from the editor before it reaches the database. The database checks
// the same limits again (and that every page exists).

import { z } from "zod";
import { FIELD_KEY_PATTERN } from "./field-key";

const fraction = z.number().finite().min(0).max(1);

export const boxSchema = z
  .object({
    page: z.number().int().min(1).max(50),
    x: fraction,
    y: fraction,
    w: z.number().finite().gt(0).max(1),
    h: z.number().finite().gt(0).max(1),
  })
  .refine((b) => b.x + b.w <= 1.000001 && b.y + b.h <= 1.000001, "A box must stay on its page.");

export const fieldTypeSchema = z.enum([
  "text",
  "multiline",
  "number",
  "date",
  "time",
  "datetime",
  "checkbox",
  "radio",
  "select",
  "signature",
  "initials",
]);

export const gradingMethodSchema = z.enum([
  "exact",
  "one_of",
  "numeric_tolerance",
  "date_time_tolerance",
  "keywords",
  "ai_rubric",
  "manual",
  "not_graded",
]);

const optionSchema = z.object({
  value: z.string().trim().min(1, "Every choice needs a value.").max(200),
  label: z.string().trim().max(200),
  box: boxSchema.optional(),
});

export const fieldSchema = z
  .object({
    key: z.string().regex(FIELD_KEY_PATTERN, "Keys are lowercase letters, digits and underscores, starting with a letter."),
    label: z.string().trim().min(1, "Every field needs a label.").max(200),
    field_type: fieldTypeSchema,
    options: z.array(optionSchema).max(100),
    page: z.number().int().min(1).max(50),
    x: fraction,
    y: fraction,
    w: z.number().finite().gt(0).max(1),
    h: z.number().finite().gt(0).max(1),
    font_size: z.number().min(4).max(72).nullable(),
    max_length: z.number().int().min(1).max(10000).nullable(),
    tab_order: z.number().int().min(0),
    required: z.boolean(),
    guidance: z.string().max(4000),
    grading_method: gradingMethodSchema,
    points: z.number().min(0).max(1000),
  })
  .superRefine((f, ctx) => {
    if (f.x + f.w > 1.000001 || f.y + f.h > 1.000001) {
      ctx.addIssue({ code: "custom", message: `"${f.label}" runs off the page.` });
    }
    if ((f.field_type === "radio" || f.field_type === "select") && f.options.length < 2) {
      ctx.addIssue({ code: "custom", message: `"${f.label}" needs at least two choices.` });
    }
    if (f.field_type === "radio" && f.options.some((o) => !o.box || o.box.page !== f.page)) {
      ctx.addIssue({ code: "custom", message: `Every choice of "${f.label}" needs a box on page ${f.page}.` });
    }
    const values = f.options.map((o) => o.value);
    if (new Set(values).size !== values.length) {
      ctx.addIssue({ code: "custom", message: `"${f.label}" has two choices with the same value.` });
    }
  });

export const layoutSchema = z
  .array(fieldSchema)
  .max(500, "A form can have at most 500 fields.")
  .superRefine((fields, ctx) => {
    const seen = new Set<string>();
    for (const f of fields) {
      if (seen.has(f.key)) ctx.addIssue({ code: "custom", message: `Two fields use the key "${f.key}".` });
      seen.add(f.key);
    }
  });

export type LayoutInput = z.infer<typeof layoutSchema>;
