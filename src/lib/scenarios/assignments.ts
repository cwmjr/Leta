import "server-only";
import { courseLessons } from "@/lib/learn/courses";
import { listCourseItems, listCourses, memberModules } from "@/lib/learn/store";
import type { Course, CourseItem } from "@/lib/learn/types";
import type { Assignment, ScenarioRow } from "./types";
import { listAssignmentItems, listAssignments, listScenarios, listSubmissions, type AssignmentItem, type SubmissionSummary } from "./store";

// What's assigned to a trainee and how far they are. Reads as the signed-in user.

export type AssignedLesson = { id: string; title: string; done: boolean };
export type AssignedScenario = {
  scenario: ScenarioRow;
  /** Newest first. */
  attempts: SubmissionSummary[];
};
export type AssignedCourse = { id: string; title: string; lessons: AssignedLesson[] };
export type AssignedWork = {
  assignment: Assignment;
  /** Every lesson in it, each once, courses' lessons included. */
  lessons: AssignedLesson[];
  /** Its courses, with their own lessons, for showing them together. */
  courses: AssignedCourse[];
  scenarios: AssignedScenario[];
};

type OpenModules = { module: { id: string }; lessons: { id: string; title: string }[] }[];
export type Courses = { courses: Pick<Course, "id" | "title">[]; items: CourseItem[] };
const NO_COURSES: Courses = { courses: [], items: [] };

/** The lessons behind an assignment's courses, modules and single lessons, each once. */
export function lessonsIn(items: AssignmentItem[], modules: OpenModules, done: ReadonlySet<string>, courses: Courses = NO_COURSES): AssignedLesson[] {
  const out = new Map<string, AssignedLesson>();
  for (const i of items) {
    const found = i.course_id
      ? courseLessons(i.course_id, courses.items, modules)
      : i.module_id
        ? (modules.find((m) => m.module.id === i.module_id)?.lessons ?? [])
        : i.lesson_id
          ? modules.flatMap((m) => m.lessons).filter((l) => l.id === i.lesson_id)
          : [];
    for (const l of found) if (!out.has(l.id)) out.set(l.id, { id: l.id, title: l.title, done: done.has(l.id) });
  }
  return [...out.values()];
}

/** An assignment's courses that have something open in them, each with its lessons. */
export function coursesIn(items: AssignmentItem[], modules: OpenModules, done: ReadonlySet<string>, courses: Courses): AssignedCourse[] {
  return items.flatMap((i) => {
    const course = i.course_id ? courses.courses.find((c) => c.id === i.course_id) : undefined;
    const lessons = course ? courseLessons(course.id, courses.items, modules) : [];
    return course && lessons.length ? [{ id: course.id, title: course.title, lessons: lessons.map((l) => ({ id: l.id, title: l.title, done: done.has(l.id) })) }] : [];
  });
}

/** A trainee's assignments and the practice scenarios anyone may try, with their own attempts. */
export async function myWork(agencyId: string, userId: string): Promise<{ assigned: AssignedWork[]; practice: AssignedScenario[] }> {
  const [assignments, items, scenarios, learn, submissions, courseList, courseItems] = await Promise.all([
    listAssignments(agencyId),
    listAssignmentItems(agencyId),
    listScenarios(agencyId),
    memberModules(agencyId, userId),
    listSubmissions(agencyId, { userId }),
    listCourses(agencyId),
    listCourseItems(agencyId),
  ]);
  const courses = { courses: courseList, items: courseItems };
  const byId = new Map(scenarios.map((s) => [s.id, s]));
  const attempts = (scenarioId: string, assignmentId: string | null) => submissions.filter((s) => s.scenario_id === scenarioId && s.assignment_id === assignmentId);
  const assigned = assignments.map((assignment): AssignedWork => {
    const own = items.filter((i) => i.assignment_id === assignment.id);
    return {
      assignment,
      lessons: lessonsIn(own, learn.modules, learn.completed, courses),
      courses: coursesIn(own, learn.modules, learn.completed, courses),
      scenarios: own.flatMap((i) => {
        const scenario = i.scenario_id ? byId.get(i.scenario_id) : undefined;
        if (!scenario) return [];
        const tries = attempts(scenario.id, assignment.id);
        // One that was taken away again only shows if they've worked on it.
        return (scenario.current_version_id && !scenario.archived_at) || tries.length ? [{ scenario, attempts: tries }] : [];
      }),
    };
  });
  // Soonest first; work without a date comes last.
  assigned.sort((a, b) => (a.assignment.due_at ?? "9").localeCompare(b.assignment.due_at ?? "9"));
  return {
    assigned,
    practice: scenarios.filter((s) => s.pool === "practice" && s.current_version_id && !s.archived_at).map((scenario) => ({ scenario, attempts: attempts(scenario.id, null) })),
  };
}
