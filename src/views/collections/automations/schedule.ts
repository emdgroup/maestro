/**
 * The two things about a schedule that are needed outside the editor.
 *
 * Everything else about reading a cron expression lives in `cron/`, and the row uses the same
 * sentence builder the editor does: a row that fell back to raw cron whenever the schedule was
 * unusual would be describing it a second way.
 */

import { describeExpression } from "./cron/describe";

/** What the row says under an automation's name. */
export function describeSchedule(cron: string | null | undefined): string {
  if (!cron) return "Manual only";
  const reading = describeExpression(cron);
  // An expression that cannot be read is shown as it is. It was stored by an older build or
  // written by hand, and rewriting it into something readable would change when it fires.
  return "error" in reading ? cron : reading.text;
}
