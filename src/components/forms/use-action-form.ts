import { startTransition, useActionState, useEffect, useRef } from "react";
import { initialActionState, type ActionState } from "@/lib/types";

type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * useActionState for a <form>, without the form being cleared when the server turns it down.
 *
 * Given to <form action> directly, an action makes React reset the form after every submission, failed ones
 * included, so a field error wiped out everything the person had typed. Here onSubmit sends the same FormData
 * itself, which React doesn't follow with a reset, and the form is reset only when the action succeeds, as it
 * was before. `action` stays on the form so it still submits before the page has hydrated. SubmitButton keeps
 * showing the pending state: React marks the form pending when onSubmit starts a transition.
 *
 *   const [state, form] = useActionForm(save);
 *   return <form {...form}>…<SubmitButton>Save</SubmitButton></form>;
 */
export function useActionForm(action: FormAction) {
  const [state, formAction, pending] = useActionState(action, initialActionState);
  const submitted = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (state.ok) submitted.current?.reset();
  }, [state]);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitted.current = e.currentTarget;
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => formAction(data));
  }

  return [state, { action: formAction, onSubmit }, pending] as const;
}
