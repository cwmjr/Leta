/** What anyone is told when Elassan can't do something for them now and trying the next item won't help either. */
export const UNAVAILABLE = "Elassan can't do this right now. Try again later, or contact Elassan support if it keeps happening.";

/** Whether to stop a run of many items instead of going on to the next: it would be turned down too. */
export const isUnavailable = (message: string | undefined) => !!message?.includes(UNAVAILABLE);
