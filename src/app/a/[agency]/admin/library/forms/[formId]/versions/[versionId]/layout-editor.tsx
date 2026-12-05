"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlignHorizontalJustifyStartIcon,
  AlignVerticalJustifyStartIcon,
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  CopyIcon,
  EyeIcon,
  ListOrderedIcon,
  Loader2Icon,
  MoveHorizontalIcon,
  MoveVerticalIcon,
  PlusIcon,
  Redo2Icon,
  SaveIcon,
  SparklesIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FIELD_KEY_PATTERN, toFieldKey, uniqueKey } from "@/lib/forms/field-key";
import { boundingBox, boxFromCorners, clampBox, readingOrder } from "@/lib/forms/geometry";
import { layoutSchema } from "@/lib/forms/schema";
import {
  DEFAULT_GRADING,
  FIELD_TYPE_LABELS,
  GRADING_METHOD_LABELS,
  type Box,
  type FieldOption,
  type FormField,
  type FormFieldType,
  type GradingMethod,
} from "@/lib/library/types";
import type { SignedPage } from "@/lib/library/forms";
import type { ActionState } from "@/lib/types";
import { cn } from "@/lib/utils";

type EditorField = FormField & { uid: string };
type Drag =
  | {
      kind: "move";
      rect: DOMRect;
      x0: number;
      y0: number;
      snapshot: EditorField[];
      uids: string[];
      moved: boolean;
      /** The radio choice pressed, if any, and whether its field was already selected. */
      option: { uid: string; index: number; wasSelected: boolean } | null;
    }
  | { kind: "move-option"; rect: DOMRect; x0: number; y0: number; snapshot: EditorField[]; uid: string; index: number; moved: boolean }
  | { kind: "resize"; rect: DOMRect; x0: number; y0: number; snapshot: EditorField[]; uid: string; index: number | null; moved: boolean }
  | { kind: "draw"; rect: DOMRect; page: number; x0: number; y0: number; box: Box | null; additive: boolean };

const NUDGE = 0.001;
const NUDGE_BIG = 0.01;
/** How big a field is when it's added with the button, as parts of the page's width. Others are like text. */
const NEW_SIZE: Partial<Record<FormFieldType, [w: number, h: number]>> = {
  multiline: [0.6, 0.12],
  checkbox: [0.022, 0.022],
  radio: [0.15, 0.022],
  signature: [0.35, 0.04],
  initials: [0.08, 0.03],
};
const FIELD_TYPES = Object.keys(FIELD_TYPE_LABELS) as FormFieldType[];
const GRADING_METHODS = Object.keys(GRADING_METHOD_LABELS) as GradingMethod[];
const pct = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** Every box a field occupies: its own, or one per choice for radio groups. */
const boxesOf = (f: FormField): Box[] => (f.field_type === "radio" ? f.options.flatMap((o) => (o.box ? [o.box] : [])) : [f]);

/** Radio fields keep their own box equal to the bounding box of their choices. */
function normalise(f: EditorField): EditorField {
  if (f.field_type !== "radio") return f;
  const boxes = f.options.flatMap((o) => (o.box ? [o.box] : []));
  return boxes.length ? { ...f, ...boundingBox(boxes) } : f;
}

function shift(f: EditorField, dx: number, dy: number): EditorField {
  const move = (b: Box) => clampBox({ ...b, x: b.x + dx, y: b.y + dy });
  if (f.field_type === "radio") {
    return normalise({ ...f, options: f.options.map((o) => (o.box ? { ...o, box: move(o.box) } : o)) });
  }
  return { ...f, ...move(f) };
}

/** Choice boxes laid out left to right inside a box. */
function splitIntoChoices(box: Box, count: number): Box[] {
  const size = Math.min(box.h, box.w / (count * 1.5));
  return Array.from({ length: count }, (_, i) =>
    clampBox({ page: box.page, x: box.x + i * (box.w / count), y: box.y, w: size, h: size }),
  );
}

function convertType(f: EditorField, type: FormFieldType): EditorField {
  const grading = f.grading_method === DEFAULT_GRADING[f.field_type] ? DEFAULT_GRADING[type] : f.grading_method;
  const base = { ...f, field_type: type, grading_method: grading };
  if (type === "radio") {
    const existing = f.options.length >= 2 ? f.options : [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];
    const boxes = splitIntoChoices(f, existing.length);
    return normalise({ ...base, options: existing.map((o, i) => ({ value: o.value, label: o.label, box: o.box ?? boxes[i] })) });
  }
  if (type === "select") {
    const opts = f.options.length >= 2 ? f.options : [{ value: "option_1", label: "Option 1" }, { value: "option_2", label: "Option 2" }];
    return { ...base, options: opts.map(({ value, label }) => ({ value, label })) };
  }
  if (type === "checkbox") return { ...base, options: [{ value: f.options[0]?.value || "Yes", label: "Checked" }] };
  return { ...base, options: [] };
}

export function LayoutEditor({
  pages,
  initialFields,
  formHref,
  previewHref,
  title,
  save,
  publish,
  detect,
}: {
  pages: SignedPage[];
  initialFields: FormField[];
  formHref: string;
  previewHref: string;
  title: string;
  save: (fields: FormField[]) => Promise<ActionState>;
  publish: () => Promise<ActionState>;
  /** AI field detection, when AI is connected. `estimate` is the formatted cost of one run. */
  detect?: { run: () => Promise<ActionState>; estimate: string };
}) {
  const confirmIt = useConfirm();
  const router = useRouter();
  const [detecting, startDetecting] = useTransition();
  const nextUid = useRef(initialFields.length);
  const [fields, setFields] = useState<EditorField[]>(() => initialFields.map((f, i) => ({ ...f, uid: `f${i}` })));
  const [selected, setSelected] = useState<string[]>([]);
  const [activeOption, setActiveOption] = useState<{ uid: string; index: number } | null>(null);
  const [newType, setNewType] = useState<FormFieldType>("text");
  const [zoom, setZoom] = useState(100);
  const [dirty, setDirty] = useState(false);
  const [saving, startSaving] = useTransition();
  const [drawBox, setDrawBox] = useState<Box | null>(null);
  const undoStack = useRef<EditorField[][]>([]);
  const redoStack = useRef<EditorField[][]>([]);
  const lastEdit = useRef<{ key: string; at: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const pageRefs = useRef<(HTMLElement | null)[]>([]);
  const [historySize, setHistorySize] = useState({ undo: 0, redo: 0 });
  // Event handlers read the latest fields through this ref (kept in sync after each render).
  const fieldsRef = useRef(fields);
  useLayoutEffect(() => {
    fieldsRef.current = fields;
  }, [fields]);
  const syncHistory = () => setHistorySize({ undo: undoStack.current.length, redo: redoStack.current.length });

  const byUid = useMemo(() => new Map(fields.map((f) => [f.uid, f])), [fields]);
  const single = selected.length === 1 ? byUid.get(selected[0]) : undefined;

  // ---- history ------------------------------------------------------------------------------
  const pushHistory = useCallback((snapshot: EditorField[]) => {
    undoStack.current.push(snapshot);
    if (undoStack.current.length > 100) undoStack.current.shift();
    redoStack.current = [];
    setHistorySize({ undo: undoStack.current.length, redo: 0 });
    setDirty(true);
  }, []);

  /** Applies a change and records it. Edits with the same coalesceKey within 1.5 s merge into one undo step. */
  const commit = useCallback(
    (next: EditorField[], coalesceKey?: string) => {
      const now = Date.now();
      const merge = coalesceKey && lastEdit.current?.key === coalesceKey && now - lastEdit.current.at < 1500;
      if (!merge) pushHistory(fieldsRef.current);
      else setDirty(true);
      lastEdit.current = coalesceKey ? { key: coalesceKey, at: now } : null;
      setFields(next);
    },
    [pushHistory],
  );

  const undo = () => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(fieldsRef.current);
    lastEdit.current = null;
    setFields(prev);
    syncHistory();
    setDirty(true);
  };
  const redo = () => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(fieldsRef.current);
    lastEdit.current = null;
    setFields(next);
    syncHistory();
    setDirty(true);
  };

  // ---- field operations ---------------------------------------------------------------------
  const keysExcept = (uid?: string) => new Set(fieldsRef.current.filter((f) => f.uid !== uid).map((f) => f.key));

  const update = (uid: string, patch: Partial<EditorField>, coalesceKey?: string) =>
    commit(
      fieldsRef.current.map((f) => (f.uid === uid ? normalise({ ...f, ...patch }) : f)),
      coalesceKey ? `${uid}:${coalesceKey}` : undefined,
    );

  const addField = (box: Box, type: FormFieldType) => {
    const n = fieldsRef.current.length + 1;
    const label = `New field ${n}`;
    const uid = `f${nextUid.current++}`;
    let field: EditorField = {
      uid,
      ...clampBox(box),
      key: uniqueKey(toFieldKey(label), keysExcept()),
      label,
      field_type: "text",
      options: [],
      font_size: null,
      max_length: null,
      tab_order: 0,
      required: false,
      guidance: "",
      grading_method: DEFAULT_GRADING.text,
      points: 1,
    };
    if (type !== "text") field = convertType(field, type);
    if (type === "signature" || type === "initials") field = { ...field, points: 0 };
    commit([...fieldsRef.current, field]);
    setSelected([uid]);
    setActiveOption(null);
  };

  /** Adds a field without drawing it: under the one that's selected, or in the middle of what's on screen. */
  const addWithButton = () => {
    const [w, size] = NEW_SIZE[newType] ?? [0.3, 0.03];
    const last = byUid.get(selected[selected.length - 1]);
    const middle = window.innerHeight / 2;
    const rects = pageRefs.current.map((el) => el?.getBoundingClientRect() ?? new DOMRect());
    const distance = (r: DOMRect) => Math.max(r.top - middle, middle - r.bottom, 0);
    const n = last?.page ?? rects.reduce((best, r, i) => (distance(r) < distance(rects[best]) ? i : best), 0) + 1;
    const page = pages[n - 1];
    const h = (size * page.width) / page.height;
    const rect = rects[n - 1];
    addField(last ? { page: n, x: last.x, y: last.y + last.h + 0.005, w, h } : { page: n, x: 0.5 - w / 2, y: (middle - rect.top) / (rect.height || 1), w, h }, newType);
  };

  const deleteSelected = () => {
    if (!selected.length) return;
    commit(fieldsRef.current.filter((f) => !selected.includes(f.uid)));
    setSelected([]);
    setActiveOption(null);
  };

  const duplicateSelected = () => {
    if (!selected.length) return;
    const taken = keysExcept();
    const copies: EditorField[] = [];
    for (const f of fieldsRef.current.filter((x) => selected.includes(x.uid))) {
      const key = uniqueKey(f.key, taken);
      taken.add(key);
      copies.push({ ...shift(f, 0.01, 0.01), uid: `f${nextUid.current++}`, key, label: `${f.label} (copy)`.slice(0, 200) });
    }
    commit([...fieldsRef.current, ...copies]);
    setSelected(copies.map((c) => c.uid));
  };

  /** Changes the box of the choice being worked on. */
  const withOption = (change: (b: Box) => Box) =>
    fieldsRef.current.map((f) =>
      f.uid !== activeOption?.uid ? f : normalise({ ...f, options: f.options.map((o, i) => (i === activeOption.index && o.box ? { ...o, box: clampBox(change(o.box)) } : o)) }),
    );

  const nudgeSelected = (dx: number, dy: number) => {
    if (!selected.length) return;
    if (activeOption) return commit(withOption((b) => ({ ...b, x: b.x + dx, y: b.y + dy })), `nudge:${activeOption.uid}:${activeOption.index}`);
    commit(
      fieldsRef.current.map((f) => (selected.includes(f.uid) ? shift(f, dx, dy) : f)),
      `nudge:${selected.join(",")}`,
    );
  };

  const resizeSelected = (dw: number, dh: number) => {
    if (!selected.length) return;
    if (activeOption) return commit(withOption((b) => ({ ...b, w: b.w + dw, h: b.h + dh })), `size:${activeOption.uid}:${activeOption.index}`);
    commit(
      fieldsRef.current.map((f) => (selected.includes(f.uid) && f.field_type !== "radio" ? { ...f, ...clampBox({ ...f, w: f.w + dw, h: f.h + dh }) } : f)),
      `size:${selected.join(",")}`,
    );
  };

  /** Align or size the selection to the first selected field. */
  const arrange = (mode: "left" | "top" | "width" | "height") => {
    const ref = byUid.get(selected[0]);
    if (!ref || selected.length < 2) return;
    commit(
      fieldsRef.current.map((f) => {
        if (!selected.includes(f.uid) || f.uid === ref.uid || f.page !== ref.page) return f;
        if (mode === "left") return shift(f, ref.x - f.x, 0);
        if (mode === "top") return shift(f, 0, ref.y - f.y);
        if (f.field_type === "radio") return f;
        return { ...f, ...clampBox(mode === "width" ? { ...f, w: ref.w } : { ...f, h: ref.h }) };
      }),
    );
  };

  const sortByPosition = () => commit(readingOrder(fieldsRef.current));

  const moveInOrder = (uid: string, delta: -1 | 1) => {
    const list = [...fieldsRef.current];
    const i = list.findIndex((f) => f.uid === uid);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    commit(list);
  };

  const select = (uid: string, additive: boolean) => {
    setActiveOption(null);
    setSelected((cur) => (additive ? (cur.includes(uid) ? cur.filter((u) => u !== uid) : [...cur, uid]) : [uid]));
  };

  const reveal = (uid: string) => {
    select(uid, false);
    document.getElementById(`box-${uid}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  // ---- saving -------------------------------------------------------------------------------
  /** The fields as saved: radio boxes recomputed, tab order from list position, editor ids dropped. */
  const payload = (): FormField[] =>
    fieldsRef.current.map((f, i) => {
      const rest: Partial<EditorField> = { ...normalise(f), tab_order: i };
      delete rest.uid;
      delete rest.id;
      return rest as FormField;
    });

  const doSave = (then?: () => void) =>
    startSaving(async () => {
      const check = layoutSchema.safeParse(payload());
      if (!check.success) {
        toast.error(check.error.issues[0]?.message ?? "Some fields aren't valid.");
        return;
      }
      const result = await save(check.data as FormField[]);
      if (!result.ok) {
        toast.error(result.message ?? "Couldn't save.");
        return;
      }
      setDirty(false);
      lastEdit.current = null;
      if (then) then();
      else toast.success(result.message ?? "Saved.");
    });

  const doPublish = async () => {
    if (!(await confirmIt({ title: "Publish this layout?", body: "Trainees will see it, and it can't be edited afterwards. You can start a new draft.", confirm: "Publish" }))) return;
    doSave(() =>
      startSaving(async () => {
        const result = await publish();
        if (!result.ok) return void toast.error(result.message ?? "Couldn't publish.");
        toast.success(result.message ?? "Published.");
        router.push(formHref);
      }),
    );
  };

  const doDetect = async () => {
    if (!detect) return;
    const current = fieldsRef.current.length;
    if (
      (current > 0 || dirty) &&
      !(await confirmIt({
        title: `Replace ${current > 0 ? `all ${current} field${current === 1 ? "" : "s"}` : "this layout"} with what AI finds?`,
        body: `Unsaved changes are lost. It costs about ${detect.estimate}.`,
        confirm: "Replace with AI's fields",
      }))
    ) {
      return;
    }
    startDetecting(async () => {
      const result = await detect.run();
      if (!result.ok) return void toast.error(result.message ?? "AI couldn't read this form.");
      toast.success(result.message ?? "Fields found.");
      setDirty(false);
      router.refresh();
    });
  };

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  // ---- keyboard -----------------------------------------------------------------------------
  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      doSave();
      return;
    }
    if (isTyping(e.target)) return;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateSelected();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteSelected();
    } else if (e.key === "Escape") {
      setSelected([]);
      setActiveOption(null);
    } else if (e.key.startsWith("Arrow") && selected.length) {
      e.preventDefault();
      const step = e.shiftKey ? NUDGE_BIG : NUDGE;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      if (e.altKey) resizeSelected(dx, dy);
      else nudgeSelected(dx, dy);
    }
  };

  // ---- pointer ------------------------------------------------------------------------------
  const point = (e: React.PointerEvent, rect: DOMRect) => ({
    x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
    y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
  });

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>, page: number) => {
    if (e.button !== 0) return;
    const overlay = e.currentTarget;
    const rect = overlay.getBoundingClientRect();
    const { x, y } = point(e, rect);
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-uid]");
    overlay.setPointerCapture(e.pointerId);
    overlay.focus({ preventScroll: true });

    if (!target) {
      drag.current = { kind: "draw", rect, page, x0: x, y0: y, box: null, additive: e.shiftKey };
      return;
    }
    const uid = target.dataset.uid!;
    const option = target.dataset.option !== undefined ? Number(target.dataset.option) : null;
    const handle = (e.target as HTMLElement).dataset.handle === "resize";
    const snapshot = fieldsRef.current;

    if (handle) {
      drag.current = { kind: "resize", rect, x0: x, y0: y, snapshot, uid, index: option, moved: false };
      return;
    }
    if (option !== null && activeOption?.uid === uid && activeOption.index === option) {
      drag.current = { kind: "move-option", rect, x0: x, y0: y, snapshot, uid, index: option, moved: false };
      return;
    }
    const wasSelected = selected.length === 1 && selected[0] === uid;
    let uids = selected;
    if (e.shiftKey) {
      select(uid, true);
      uids = selected.includes(uid) ? selected.filter((u) => u !== uid) : [...selected, uid];
    } else if (!selected.includes(uid)) {
      setSelected([uid]);
      setActiveOption(null);
      uids = [uid];
    }
    drag.current = {
      kind: "move",
      rect,
      x0: x,
      y0: y,
      snapshot,
      uids,
      moved: false,
      option: option !== null ? { uid, index: option, wasSelected } : null,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const { x, y } = point(e, d.rect);
    if (d.kind === "draw") {
      d.box = boxFromCorners(d.page, d.x0, d.y0, x, y);
      setDrawBox(d.box);
      return;
    }
    let dx = x - d.x0;
    let dy = y - d.y0;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001 && !d.moved) return;
    d.moved = true;

    if (d.kind === "move") {
      const moving = d.snapshot.filter((f) => d.uids.includes(f.uid));
      const boxes = moving.flatMap(boxesOf);
      if (!boxes.length) return;
      // Keep the whole group on the page so it moves as one.
      dx = Math.min(Math.max(dx, -Math.min(...boxes.map((b) => b.x))), 1 - Math.max(...boxes.map((b) => b.x + b.w)));
      dy = Math.min(Math.max(dy, -Math.min(...boxes.map((b) => b.y))), 1 - Math.max(...boxes.map((b) => b.y + b.h)));
      setFields(d.snapshot.map((f) => (d.uids.includes(f.uid) ? shift(f, dx, dy) : f)));
    } else if (d.kind === "move-option") {
      setFields(
        d.snapshot.map((f) =>
          f.uid !== d.uid
            ? f
            : normalise({
                ...f,
                options: f.options.map((o, i) =>
                  i === d.index && o.box ? { ...o, box: clampBox({ ...o.box, x: o.box.x + dx, y: o.box.y + dy }) } : o,
                ),
              }),
        ),
      );
    } else if (d.kind === "resize") {
      setFields(
        d.snapshot.map((f) => {
          if (f.uid !== d.uid) return f;
          if (d.index !== null) {
            return normalise({
              ...f,
              options: f.options.map((o, i) =>
                i === d.index && o.box ? { ...o, box: clampBox({ ...o.box, w: o.box.w + dx, h: o.box.h + dy }) } : o,
              ),
            });
          }
          return { ...f, ...clampBox({ ...f, w: f.w + dx, h: f.h + dy }) };
        }),
      );
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (!d) return;
    if (d.kind === "draw") {
      setDrawBox(null);
      if (d.box && d.box.w > 0.01 && d.box.h > 0.006) addField(d.box, newType);
      else if (!d.additive) {
        setSelected([]);
        setActiveOption(null);
      }
      return;
    }
    if (d.moved) {
      pushHistory(d.snapshot);
      lastEdit.current = null;
    } else if (d.kind === "move" && d.option?.wasSelected && !e.shiftKey) {
      // Second click on a choice of the selected radio group: pick that choice to move it alone.
      setActiveOption({ uid: d.option.uid, index: d.option.index });
    } else if (d.kind === "move" && !e.shiftKey && d.uids.length > 1) {
      // A click (no drag) on one field of a multi-selection selects just that field.
      const target = (e.target as HTMLElement).closest<HTMLElement>("[data-uid]");
      if (target?.dataset.uid) setSelected([target.dataset.uid]);
    }
  };

  // ---- render -------------------------------------------------------------------------------
  const zoomBy = (delta: number) => setZoom((z) => Math.min(250, Math.max(50, z + delta)));

  return (
    <div className="space-y-3" onKeyDown={onKeyDown}>
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={formHref}
          onClick={async (e) => {
            if (!dirty) return;
            e.preventDefault();
            if (await confirmIt({ title: "Leave without saving your changes?", confirm: "Leave without saving", cancel: "Keep editing", destructive: true })) router.push(formHref);
          }}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" aria-hidden />
          Back
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h1>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {detecting ? "AI is reading the form…" : saving ? "Saving…" : dirty ? "Unsaved changes" : "All changes saved"}
        </span>
        {detect && fields.length > 0 && (
          <Button variant="outline" size="sm" onClick={doDetect} disabled={detecting || saving}>
            {detecting ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            Re-detect with AI
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={() => (dirty ? doSave(() => router.push(previewHref)) : router.push(previewHref))}
        >
          <EyeIcon aria-hidden />
          Preview
        </Button>
        <Button variant="outline" size="sm" onClick={() => doSave()} disabled={saving || !dirty}>
          {saving ? <Loader2Icon className="animate-spin" aria-hidden /> : <SaveIcon aria-hidden />}
          Save
        </Button>
        <Button size="sm" onClick={doPublish} disabled={saving || fields.length === 0}>
          Publish
        </Button>
      </div>

      {detect && fields.length === 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
          <SparklesIcon className="size-5 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">Let AI find the fields</p>
            <p className="text-muted-foreground">
              AI reads the page{pages.length === 1 ? "" : "s"} and places a box on every cell to fill in, with a label and
              type. You check and adjust them before publishing. About {detect.estimate} for {pages.length} page
              {pages.length === 1 ? "" : "s"}; it takes a minute or two.
            </p>
          </div>
          <Button size="sm" onClick={doDetect} disabled={detecting}>
            {detecting ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            {detecting ? "Reading the form…" : "Find fields with AI"}
          </Button>
        </div>
      )}

      {/* Toolbar */}
      <div className="sticky top-14 z-20 flex flex-wrap items-center gap-1 rounded-lg border bg-background/95 p-1.5 backdrop-blur">
        <label className="flex items-center gap-1.5 pr-1 text-xs text-muted-foreground">
          New field
          <NativeSelect
            aria-label="Type of new fields"
            className="h-7 w-36 text-xs"
            value={newType}
            onChange={(e) => setNewType(e.target.value as FormFieldType)}
          >
            {FIELD_TYPES.map((t) => (
              <option key={t} value={t}>
                {FIELD_TYPE_LABELS[t]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <ToolButton label="Add a field without drawing it" onClick={addWithButton}>
          <PlusIcon />
        </ToolButton>
        <Divider />
        <ToolButton label="Undo (Ctrl+Z)" onClick={undo} disabled={!historySize.undo}>
          <Undo2Icon />
        </ToolButton>
        <ToolButton label="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={!historySize.redo}>
          <Redo2Icon />
        </ToolButton>
        <Divider />
        <ToolButton label="Duplicate (Ctrl+D)" onClick={duplicateSelected} disabled={!selected.length}>
          <CopyIcon />
        </ToolButton>
        <ToolButton label="Delete (Del)" onClick={deleteSelected} disabled={!selected.length}>
          <Trash2Icon />
        </ToolButton>
        <Divider />
        <ToolButton label="Align left edges" onClick={() => arrange("left")} disabled={selected.length < 2}>
          <AlignHorizontalJustifyStartIcon />
        </ToolButton>
        <ToolButton label="Align top edges" onClick={() => arrange("top")} disabled={selected.length < 2}>
          <AlignVerticalJustifyStartIcon />
        </ToolButton>
        <ToolButton label="Same width" onClick={() => arrange("width")} disabled={selected.length < 2}>
          <MoveHorizontalIcon />
        </ToolButton>
        <ToolButton label="Same height" onClick={() => arrange("height")} disabled={selected.length < 2}>
          <MoveVerticalIcon />
        </ToolButton>
        <Divider />
        <ToolButton label="Set tab order from position" onClick={sortByPosition} disabled={fields.length < 2}>
          <ListOrderedIcon />
        </ToolButton>
        <div className="flex-1" />
        <ToolButton label="Zoom out" onClick={() => zoomBy(-25)} disabled={zoom <= 50}>
          <ZoomOutIcon />
        </ToolButton>
        <span className="w-10 text-center text-xs tabular-nums">{zoom}%</span>
        <ToolButton label="Zoom in" onClick={() => zoomBy(25)} disabled={zoom >= 250}>
          <ZoomInIcon />
        </ToolButton>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Pages */}
        <div className="min-w-0 overflow-x-auto rounded-lg bg-muted/50 p-3">
          <div className="mx-auto space-y-4" style={{ width: `${zoom}%` }}>
            {pages.map((page, i) => {
              const n = i + 1;
              const onPage = fields.filter((f) => f.page === n);
              return (
                <figure
                  key={page.path}
                  ref={(el) => {
                    pageRefs.current[i] = el;
                  }}
                  className="relative bg-white shadow-sm ring-1 ring-black/10"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL, sized by the page */}
                  <img
                    src={page.url}
                    width={page.width}
                    height={page.height}
                    alt={`Page ${n} of the form`}
                    className="block h-auto w-full select-none"
                    draggable={false}
                  />
                  <div
                    role="application"
                    aria-label={`Page ${n}: drag on empty space to draw a field`}
                    tabIndex={0}
                    className="absolute inset-0 cursor-crosshair touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onPointerDown={(e) => onPointerDown(e, n)}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                  >
                    {onPage.map((f) =>
                      f.field_type === "radio" ? (
                        <RadioBoxes
                          key={f.uid}
                          field={f}
                          selected={selected.includes(f.uid)}
                          activeIndex={activeOption?.uid === f.uid ? activeOption.index : null}
                        />
                      ) : (
                        <FieldBox key={f.uid} field={f} selected={selected.includes(f.uid)} showHandle={single?.uid === f.uid} />
                      ),
                    )}
                    {drawBox && drawBox.page === n && (
                      <div className="pointer-events-none absolute border-2 border-dashed border-primary bg-primary/10" style={pct(drawBox)} />
                    )}
                  </div>
                  <figcaption className="absolute right-2 bottom-1 text-[10px] text-black/40">Page {n}</figcaption>
                </figure>
              );
            })}
          </div>
        </div>

        {/* Side panel */}
        <aside className="space-y-4 lg:sticky lg:top-28 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto">
          <div className="rounded-xl border bg-card p-3">
            {single ? (
              <FieldProperties
                key={single.uid}
                field={single}
                keyTaken={(k) => keysExcept(single.uid).has(k)}
                activeOption={activeOption?.uid === single.uid ? activeOption.index : null}
                onActivateOption={(index) => setActiveOption(index === null ? null : { uid: single.uid, index })}
                onChange={(patch, coalesce) => update(single.uid, patch, coalesce)}
                onType={(type) => commit(fieldsRef.current.map((f) => (f.uid === single.uid ? convertType(f, type) : f)))}
              />
            ) : selected.length > 1 ? (
              <div className="space-y-2 text-sm">
                <p className="font-medium">{selected.length} fields selected</p>
                <p className="text-muted-foreground">
                  Drag or use the arrow keys to move them together. Align and size tools use the first field you
                  selected as the guide.
                </p>
              </div>
            ) : (
              <div className="space-y-2 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">Place the fillable cells</p>
                <ul className="list-disc space-y-1 pl-4">
                  <li>Drag on an empty part of the page to draw a field of the type chosen in the toolbar, or add one with the plus button.</li>
                  <li>Click a field to edit it; Shift-click to select several.</li>
                  <li>Drag to move, drag the corner square to resize.</li>
                  <li>Arrow keys move what&apos;s selected, and Alt with an arrow key resizes it. Hold Shift for bigger steps.</li>
                  <li>Ctrl+D duplicates, Delete removes, Ctrl+Z undoes, Ctrl+S saves.</li>
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-xl border bg-card">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <p className="text-sm font-medium">Tab order ({fields.length})</p>
              <Button variant="ghost" size="xs" onClick={sortByPosition} disabled={fields.length < 2}>
                By position
              </Button>
            </div>
            {fields.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">No fields yet.</p>
            ) : (
              <ol className="max-h-80 overflow-y-auto py-1 text-sm">
                {fields.map((f, i) => (
                  <li
                    key={f.uid}
                    className={cn("group flex items-center gap-1 px-2 py-0.5", selected.includes(f.uid) && "bg-primary/10")}
                  >
                    <span className="w-6 text-right text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                    <button
                      type="button"
                      aria-pressed={selected.includes(f.uid)}
                      onClick={(e) => (e.shiftKey ? select(f.uid, true) : reveal(f.uid))}
                      className="min-w-0 flex-1 truncate rounded px-1 py-0.5 text-left hover:bg-muted"
                      title={`${f.key} · ${FIELD_TYPE_LABELS[f.field_type]} · page ${f.page}`}
                    >
                      {f.label}
                    </button>
                    <span className="hidden text-[10px] text-muted-foreground group-hover:inline">p{f.page}</span>
                    <Button variant="ghost" size="icon-xs" aria-label={`Move ${f.label} up`} onClick={() => moveInOrder(f.uid, -1)} disabled={i === 0}>
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Move ${f.label} down`}
                      onClick={() => moveInOrder(f.uid, 1)}
                      disabled={i === fields.length - 1}
                    >
                      <ArrowDownIcon />
                    </Button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

function Divider() {
  return <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />;
}

function ToolButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </Button>
  );
}

const TYPE_STYLES: Partial<Record<FormFieldType, string>> = {
  checkbox: "border-emerald-500/80 bg-emerald-400/15",
  radio: "border-emerald-500/80 bg-emerald-400/15",
  signature: "border-violet-500/80 bg-violet-400/15",
  initials: "border-violet-500/80 bg-violet-400/15",
  multiline: "border-amber-500/80 bg-amber-300/15",
};

function FieldBox({ field, selected, showHandle }: { field: EditorField; selected: boolean; showHandle: boolean }) {
  return (
    <div
      id={`box-${field.uid}`}
      data-uid={field.uid}
      title={`${field.label} (${FIELD_TYPE_LABELS[field.field_type]})`}
      className={cn(
        "absolute cursor-move border",
        TYPE_STYLES[field.field_type] ?? "border-sky-500/80 bg-sky-400/15",
        selected && "z-10 border-2 border-primary bg-primary/20 ring-2 ring-primary/30",
      )}
      style={pct(field)}
    >
      {field.required && <span className="pointer-events-none absolute top-0 right-0.5 text-[10px] leading-none text-red-600">*</span>}
      {selected && (
        <span className="pointer-events-none absolute -top-5 left-0 max-w-60 truncate rounded bg-primary px-1 text-[10px] leading-4 text-primary-foreground">
          {field.label}
        </span>
      )}
      {showHandle && (
        <span
          data-handle="resize"
          className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-primary"
          aria-hidden
        />
      )}
    </div>
  );
}

function RadioBoxes({ field, selected, activeIndex }: { field: EditorField; selected: boolean; activeIndex: number | null }) {
  return (
    <>
      <div
        id={`box-${field.uid}`}
        className={cn("pointer-events-none absolute border border-dashed border-emerald-600/50", selected && "border-primary")}
        style={pct(field)}
      >
        {selected && (
          <span className="absolute -top-5 left-0 max-w-60 truncate rounded bg-primary px-1 text-[10px] leading-4 text-primary-foreground">
            {field.label}
          </span>
        )}
      </div>
      {field.options.map((o, i) =>
        o.box ? (
          <div
            key={i}
            data-uid={field.uid}
            data-option={i}
            title={`${field.label}: ${o.label || o.value}`}
            className={cn(
              "absolute cursor-move rounded-full border",
              TYPE_STYLES.radio,
              selected && "border-2 border-primary bg-primary/20",
              activeIndex === i && "z-10 ring-2 ring-amber-500",
            )}
            style={pct(o.box)}
          >
            {activeIndex === i && (
              <span
                data-handle="resize"
                className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-amber-500"
                aria-hidden
              />
            )}
          </div>
        ) : null,
      )}
    </>
  );
}

function FieldProperties({
  field,
  keyTaken,
  activeOption,
  onActivateOption,
  onChange,
  onType,
}: {
  field: EditorField;
  keyTaken: (key: string) => boolean;
  activeOption: number | null;
  onActivateOption: (index: number | null) => void;
  onChange: (patch: Partial<EditorField>, coalesce?: string) => void;
  onType: (type: FormFieldType) => void;
}) {
  const [keyDraft, setKeyDraft] = useState(field.key);
  const keyError = !FIELD_KEY_PATTERN.test(keyDraft)
    ? "Lowercase letters, digits and _, starting with a letter."
    : keyTaken(keyDraft)
      ? "Another field already uses this key."
      : "";
  const id = (s: string) => `prop-${field.uid}-${s}`;
  const isText = ["text", "multiline", "number", "signature", "initials"].includes(field.field_type);

  const setOptions = (options: FieldOption[]) => onChange({ options });
  const addChoice = () => {
    const n = field.options.length + 1;
    const last = field.options.at(-1)?.box;
    const box = last ? clampBox({ ...last, x: last.x + last.w * 2 }) : undefined;
    setOptions([...field.options, { value: `option_${n}`, label: `Option ${n}`, ...(field.field_type === "radio" && box ? { box } : {}) }]);
  };

  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-1.5">
        <Label htmlFor={id("label")}>Label</Label>
        <Input id={id("label")} value={field.label} maxLength={200} onChange={(e) => onChange({ label: e.target.value }, "label")} />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor={id("key")}>Key</Label>
          <button
            type="button"
            className="text-xs text-primary hover:underline"
            onClick={() => {
              const next = toFieldKey(field.label);
              setKeyDraft(next);
              if (!keyTaken(next)) onChange({ key: next });
            }}
          >
            From label
          </button>
        </div>
        <Input
          id={id("key")}
          className="font-mono text-xs"
          value={keyDraft}
          aria-invalid={Boolean(keyError)}
          onChange={(e) => {
            const v = e.target.value.trim();
            setKeyDraft(v);
            if (FIELD_KEY_PATTERN.test(v) && !keyTaken(v)) onChange({ key: v }, "key");
          }}
        />
        {keyError ? (
          <p className="text-xs text-destructive">{keyError}</p>
        ) : (
          <p className="text-xs text-muted-foreground">Answer keys and grading refer to the field by this.</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor={id("type")}>Type</Label>
          <NativeSelect id={id("type")} value={field.field_type} onChange={(e) => onType(e.target.value as FormFieldType)}>
            {FIELD_TYPES.map((t) => (
              <option key={t} value={t}>
                {FIELD_TYPE_LABELS[t]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id("points")}>Points</Label>
          <Input
            id={id("points")}
            type="number"
            min={0}
            max={1000}
            step={0.5}
            value={field.points}
            onChange={(e) => onChange({ points: Math.max(0, Number(e.target.value) || 0) }, "points")}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={id("grading")}>How it&apos;s scored</Label>
        <NativeSelect
          id={id("grading")}
          value={field.grading_method}
          onChange={(e) => onChange({ grading_method: e.target.value as GradingMethod })}
        >
          {GRADING_METHODS.map((m) => (
            <option key={m} value={m}>
              {GRADING_METHOD_LABELS[m]}
            </option>
          ))}
        </NativeSelect>
        <p className="text-xs text-muted-foreground">The default for this field. Each scenario&apos;s answer key can override it.</p>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={field.required} onChange={(e) => onChange({ required: e.target.checked })} className="size-4 accent-primary" />
        Required on the real form
      </label>

      {(field.field_type === "select" || field.field_type === "radio") && (
        <div className="space-y-1.5">
          <p className="font-medium">Choices</p>
          {field.field_type === "radio" && (
            <p className="text-xs text-muted-foreground">
              Click a choice&apos;s circle on the page, then click it again to move or resize just that choice.
            </p>
          )}
          <ul className="space-y-1">
            {field.options.map((o, i) => (
              <li key={i} className={cn("flex items-center gap-1 rounded", activeOption === i && "bg-amber-100 dark:bg-amber-950")}>
                <Input
                  aria-label={`Choice ${i + 1} value`}
                  className="h-7 font-mono text-xs"
                  value={o.value}
                  onFocus={() => field.field_type === "radio" && onActivateOption(i)}
                  onChange={(e) =>
                    setOptions(field.options.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))
                  }
                />
                <Input
                  aria-label={`Choice ${i + 1} label`}
                  className="h-7 text-xs"
                  value={o.label}
                  onFocus={() => field.field_type === "radio" && onActivateOption(i)}
                  onChange={(e) =>
                    setOptions(field.options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                  }
                />
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove choice ${i + 1}`}
                  disabled={field.options.length <= 2}
                  onClick={() => {
                    onActivateOption(null);
                    setOptions(field.options.filter((_, j) => j !== i));
                  }}
                >
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="outline" size="xs" onClick={addChoice} disabled={field.options.length >= 100}>
            <PlusIcon />
            Add choice
          </Button>
        </div>
      )}

      {field.field_type === "checkbox" && (
        <div className="space-y-1.5">
          <Label htmlFor={id("checked")}>Value when checked</Label>
          <Input
            id={id("checked")}
            value={field.options[0]?.value ?? "Yes"}
            onChange={(e) => onChange({ options: [{ value: e.target.value, label: "Checked" }] }, "checked")}
          />
        </div>
      )}

      {isText && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label htmlFor={id("maxlen")}>Max characters</Label>
            <Input
              id={id("maxlen")}
              type="number"
              min={1}
              placeholder="None"
              value={field.max_length ?? ""}
              onChange={(e) => onChange({ max_length: e.target.value ? Math.max(1, Math.floor(Number(e.target.value))) : null }, "maxlen")}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id("font")}>Font size</Label>
            <Input
              id={id("font")}
              type="number"
              min={4}
              max={72}
              placeholder="Auto"
              value={field.font_size ?? ""}
              onChange={(e) => onChange({ font_size: e.target.value ? Math.min(72, Math.max(4, Number(e.target.value))) : null }, "font")}
            />
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor={id("guidance")}>Guidance for trainees</Label>
        <Textarea
          id={id("guidance")}
          rows={3}
          maxLength={4000}
          value={field.guidance}
          placeholder="What goes here and why, per policy. Shown in Learn walkthroughs."
          onChange={(e) => onChange({ guidance: e.target.value }, "guidance")}
        />
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        Page {field.page} · {(field.x * 100).toFixed(1)}%, {(field.y * 100).toFixed(1)}% · {(field.w * 100).toFixed(1)}% ×{" "}
        {(field.h * 100).toFixed(1)}%
      </p>
    </div>
  );
}
