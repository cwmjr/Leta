import { LinkIcon } from "lucide-react";
import { EmptyState } from "@/components/shell/empty-state";

export default function ShareNotFound() {
  return (
    <EmptyState icon={LinkIcon} title="Link Not Found" as="h1">
      It may have expired or been turned off, or part of the address may be missing. Ask whoever sent it for a new one.
    </EmptyState>
  );
}
