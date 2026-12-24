import { AppError } from "@masulino/contracts";
import { requirePermission, type ActorContext } from "@masulino/core";
import {
  birthdayMailExample,
  kitaMailExample,
  renderPromoMail,
  type DesignedMail,
} from "./designed-mail";
import { readSmtpConfig, sendSmtpMail } from "./smtp";

export type PromoKind = "birthday" | "kita";

export function promoPreview(kind: PromoKind, paket = "Deluxe"): DesignedMail {
  if (kind === "birthday") {
    return renderPromoMail("birthday", { ...birthdayMailExample, paket }, "preview");
  }
  return renderPromoMail("kita", kitaMailExample, "preview");
}

export async function sendPromoMail(args: {
  actor: ActorContext;
  kind: PromoKind;
  to: string;
  paket?: string;
}): Promise<void> {
  requirePermission(args.actor, "core.records.manage");
  const to = args.to.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new AppError("validation", "email");
  const paket = args.paket === "Comfort" ? "Comfort" : "Deluxe";
  const mail = args.kind === "birthday"
    ? renderPromoMail("birthday", { ...birthdayMailExample, paket }, "cid")
    : renderPromoMail("kita", kitaMailExample, "cid");
  readSmtpConfig();
  await sendSmtpMail({
    to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachments: mail.images,
  });
}
