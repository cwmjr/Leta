// Turns the form widgets of a fillable PDF (as read by pdf.js) into Elassan form fields. The browser
// code reads each page's widget annotations and converts their rectangles to page fractions; this
// module is pure so it can be unit-tested without a PDF.

import { DEFAULT_GRADING, type Box, type FieldOption, type FormField, type FormFieldType } from "@/lib/library/types";
import { toFieldKey, uniqueKey } from "./field-key";
import { boundingBox, clampBox, readingOrder } from "./geometry";

/** The parts of a pdf.js widget annotation we use, with its rectangle already as a page box. */
export type PdfWidget = {
  box: Box;
  fieldName: string;
  fieldType: "Tx" | "Btn" | "Ch" | "Sig" | string;
  alternativeText?: string;
  multiLine?: boolean;
  checkBox?: boolean;
  radioButton?: boolean;
  pushButton?: boolean;
  buttonValue?: string;
  exportValue?: string;
  options?: { exportValue?: string; displayValue?: string }[];
  maxLen?: number;
  required?: boolean;
  readOnly?: boolean;
  hidden?: boolean;
};

/** The parts of a pdf.js annotation (from page.getAnnotations()) that describe a form widget. */
export type PdfAnnotation = {
  annotationType: number;
  rect?: [number, number, number, number];
  fieldName?: string;
  fieldType?: string;
  alternativeText?: string;
  multiLine?: boolean;
  checkBox?: boolean;
  radioButton?: boolean;
  pushButton?: boolean;
  buttonValue?: string;
  exportValue?: string;
  options?: { exportValue?: string; displayValue?: string }[];
  maxLen?: number;
  readOnly?: boolean;
  hidden?: boolean;
  fieldFlags?: number;
};

/**
 * Converts one page's pdf.js annotations into widgets with page-fraction boxes. `toViewport` is the
 * page's scale-1 viewport `convertToViewportPoint`, which also handles rotated pages.
 */
export function widgetsFromAnnotations(
  annotations: PdfAnnotation[],
  page: number,
  viewport: { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] },
  widgetType: number,
): PdfWidget[] {
  const out: PdfWidget[] = [];
  for (const a of annotations) {
    if (a.annotationType !== widgetType || !a.fieldName || !a.rect) continue;
    const [x1, y1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1]);
    const [x2, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3]);
    const box = {
      page,
      x: Math.min(x1, x2) / viewport.width,
      y: Math.min(y1, y2) / viewport.height,
      w: Math.abs(x2 - x1) / viewport.width,
      h: Math.abs(y2 - y1) / viewport.height,
    };
    if (box.w <= 0 || box.h <= 0) continue;
    out.push({
      box,
      fieldName: a.fieldName,
      fieldType: a.fieldType ?? "Tx",
      alternativeText: a.alternativeText,
      multiLine: a.multiLine,
      checkBox: a.checkBox,
      radioButton: a.radioButton,
      pushButton: a.pushButton,
      buttonValue: a.buttonValue,
      exportValue: a.exportValue,
      options: a.options,
      maxLen: a.maxLen,
      readOnly: a.readOnly,
      hidden: a.hidden,
      // Bit 2 of the field flags is "Required" in the PDF spec.
      required: typeof a.fieldFlags === "number" ? (a.fieldFlags & 2) === 2 : false,
    });
  }
  return out;
}

/** Plain-language label from a field name like "Suspect.DOB" or "suspect_first_name". */
export function labelFromName(name: string): string {
  const last = name.split(".").at(-1) ?? name;
  const words = last
    .replace(/\[\d+\]$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Field";
}

/** Guesses a richer type for a text field from its name (dates, times, numbers). */
export function guessTextType(name: string, multiLine: boolean | undefined): FormFieldType {
  if (multiLine) return "multiline";
  const n = name.toLowerCase();
  if (/(^|[^a-z])(dob|date ?of ?birth)([^a-z]|$)|birth ?date/.test(n)) return "date";
  if (/date[^a-z]*time|datetime|timestamp/.test(n)) return "datetime";
  if (/(^|[^a-z])date([^a-z]|$)|_date|date_/.test(n)) return "date";
  if (/(^|[^a-z])time([^a-z]|$)|_time|time_/.test(n)) return "time";
  if (/signature|(^|[^a-z])sig([^a-z]|$)/.test(n)) return "signature";
  if (/initials?([^a-z]|$)/.test(n)) return "initials";
  if (/(^|[^a-z])(age|qty|quantity|count|number of|no of|amount|weight|height)([^a-z]|$)/.test(n)) return "number";
  return "text";
}

/**
 * Converts widgets from every page into fields. Radio buttons sharing a field name become one
 * radio field with a box per choice; push buttons, hidden and read-only widgets are skipped.
 * Fields come back in reading order with tab_order set.
 */
export function fieldsFromWidgets(widgets: PdfWidget[]): FormField[] {
  const usable = widgets.filter((w) => w.fieldName && !w.pushButton && !w.hidden && !w.readOnly);
  const radios = new Map<string, PdfWidget[]>();
  const out: FormField[] = [];
  const taken = new Set<string>();

  const base = (w: PdfWidget, type: FormFieldType, box: Box, options: FieldOption[] = []): FormField => {
    const key = uniqueKey(toFieldKey(w.fieldName), taken);
    taken.add(key);
    const label = (w.alternativeText?.trim() || labelFromName(w.fieldName)).slice(0, 200);
    return {
      ...clampBox(box),
      key,
      label,
      field_type: type,
      options,
      font_size: null,
      max_length: w.maxLen && w.maxLen > 0 ? Math.min(w.maxLen, 10000) : null,
      tab_order: 0,
      required: Boolean(w.required),
      guidance: "",
      grading_method: DEFAULT_GRADING[type],
      points: type === "signature" || type === "initials" ? 0 : 1,
    };
  };

  for (const w of usable) {
    if (w.fieldType === "Btn" && w.radioButton) {
      const group = radios.get(w.fieldName) ?? [];
      group.push(w);
      radios.set(w.fieldName, group);
    } else if (w.fieldType === "Btn") {
      out.push(base(w, "checkbox", w.box, [{ value: w.exportValue || "Yes", label: "Checked" }]));
    } else if (w.fieldType === "Ch") {
      const options = (w.options ?? [])
        .map((o) => ({ value: String(o.exportValue ?? o.displayValue ?? ""), label: String(o.displayValue ?? o.exportValue ?? "") }))
        .filter((o) => o.value !== "");
      out.push(base(w, "select", w.box, options));
    } else if (w.fieldType === "Sig") {
      out.push(base(w, "signature", w.box));
    } else {
      out.push(base(w, guessTextType(w.fieldName, w.multiLine), w.box));
    }
  }

  for (const [, group] of radios) {
    // A radio group can only be laid out on one page; keep the choices on the first widget's page.
    const page = group[0].box.page;
    const onPage = group.filter((w) => w.box.page === page);
    const options = onPage.map((w, i) => ({
      value: w.buttonValue || `option_${i + 1}`,
      label: labelFromName(w.buttonValue || `Option ${i + 1}`),
      box: clampBox(w.box),
    }));
    out.push(base(group[0], "radio", boundingBox(onPage.map((w) => w.box)), options));
  }

  return readingOrder(out).map((f, i) => ({ ...f, tab_order: i }));
}
