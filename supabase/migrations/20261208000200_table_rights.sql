-- Hosted Supabase gives signed-in users every right on new tables and leaves it to row-level security to
-- stop them. That lets a reviewer change which passage a comment points at, which only its words and kind
-- should allow. Tables that are written by functions or the server lose rights they never needed, too.
revoke update on public.submission_comments from authenticated;
grant update (category, body, suggested, created_by) on public.submission_comments to authenticated;

revoke update on
  public.standards_chunks, public.tutor_messages, public.assignment_recipients, public.submission_lessons
from authenticated;
revoke insert, update, delete on
  public.lesson_attempts, public.lesson_progress, public.video_access_log, public.submissions,
  public.submission_versions, public.submission_grades, public.submission_scores, public.submission_reviews
from authenticated;
