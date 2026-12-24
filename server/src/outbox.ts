import { drainOutbox, type OutboxJob } from "@masulino/core";
import { handleOutboxJob, recordMailSend } from "@masulino/reservations";

const drainBatch = 10;
const drainPasses = 5;

export async function handleComposedOutbox(job: OutboxJob): Promise<void> {
  await handleOutboxJob(job);
  await recordMailSend(job);
}

/** Sends mail that is already due. A failure stays in the queue for the daily cron. */
export async function sendReadyMail(
  drain: typeof drainOutbox = drainOutbox,
): Promise<void> {
  try {
    for (let pass = 0; pass < drainPasses; pass += 1) {
      const result = await drain("staff-request", handleComposedOutbox);
      if (result.claimed < drainBatch) return;
    }
  } catch {
    return;
  }
}
