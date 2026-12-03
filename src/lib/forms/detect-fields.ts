import "server-only";
import { generateText, Output } from "ai";
import sharp from "sharp";
import { gatewayOptions } from "@/lib/ai/gateway";
import { MODELS } from "@/lib/ai/models";
import { recordUsage, reportedCost } from "@/lib/ai/usage";
import { pageDetectionSchema, visionImageSize, type DetectedPage } from "./detected";

/** Rough per-page usage, for the cost shown before a run and the budget check. */
// Measured on the sample storage form: about 3,200 input and 60 output tokens per field (22
// fields → 1,300). 3,000 output tokens covers a dense page of about 50 fields.
export const DETECTION_TOKENS_PER_PAGE = { inputTokens: 3_500, outputTokens: 3_000 };

const SYSTEM = `You find where answers go on a blank paper form, so the form can be filled in on screen exactly where a person would write on paper.

For the page image you are given, list every fillable cell:
- A cell is the empty space where an answer is written or marked: a printed box, a blank line, or the space after a caption. It is never the caption itself.
- Coordinates are pixels in the image you were given, measured from its top-left corner. "box" is the writing area: inside a printed rectangle, use the rectangle's inner edges (exclude a caption printed inside the top of the box); for a blank line, span the line and about one line of handwriting above it.
- "label" is the printed caption that says what to write, in the form's own words but in sentence case (a caption printed "DATE OF TOW" becomes "Date of tow"; keep abbreviations such as VIN or DOB in capitals). Leave out instructions such as "(check one)" or "(print)". If a cell has no caption, give a short description such as "Narrative (continued)". Choice labels follow the same rules.
- "type": date, time or datetime when the caption asks for one; number for counts, ages, years, amounts and measurements; multiline for large boxes meant for several lines of writing; signature or initials for those; checkbox for a single box to tick on its own; radio when several printed options are offered and only one should be chosen (for example "REASON: □ Arrest □ Evidence □ Hazard"), with each option in "choices" with its own small box; text for everything else.
- Leave out titles, instructions, form numbers, logos, and areas marked for office use only.
- Do not invent cells that are not on the page. When unsure how big a writing area is, make the box slightly larger rather than smaller.`;

/**
 * Asks the vision model for the fillable cells on one page image. Records the usage against the
 * agency and returns the cells in the resized image's pixel space plus the call's cost.
 */
export async function detectPage(opts: {
  image: Uint8Array;
  page: number;
  pageCount: number;
  agencyId: string;
  userId: string;
  jobId: string;
}): Promise<{ detected: DetectedPage; costUsd: number }> {
  const meta = await sharp(opts.image).metadata();
  if (!meta.width || !meta.height) throw new Error(`Page ${opts.page} isn't a readable image.`);
  const size = visionImageSize(meta.width, meta.height);
  const png = await sharp(opts.image).resize(size.width, size.height, { fit: "fill" }).flatten({ background: "#ffffff" }).png().toBuffer();

  const result = await generateText({
    model: MODELS.formVision,
    system: SYSTEM,
    output: Output.object({ schema: pageDetectionSchema }),
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `Page ${opts.page} of ${opts.pageCount}. The image is ${size.width} pixels wide and ${size.height} pixels tall.`,
          },
          { type: "file", mediaType: "image/png", data: new Uint8Array(png) },
        ],
      },
    ],
    maxOutputTokens: 16_000,
    providerOptions: gatewayOptions({ userId: opts.userId, agencyId: opts.agencyId, feature: "form_field_detection" }),
  });

  const costUsd = await recordUsage({
    agencyId: opts.agencyId,
    userId: opts.userId,
    feature: "form_field_detection",
    model: MODELS.formVision,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    cacheReadTokens: result.usage.inputTokenDetails.cacheReadTokens,
    cacheWriteTokens: result.usage.inputTokenDetails.cacheWriteTokens,
    reportedCostUsd: reportedCost(result.providerMetadata),
    jobId: opts.jobId,
  });

  return {
    detected: { page: opts.page, imageWidth: size.width, imageHeight: size.height, fields: result.output.fields },
    costUsd,
  };
}

/** Runs `fn` over items with at most `limit` running at once, keeping the input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
