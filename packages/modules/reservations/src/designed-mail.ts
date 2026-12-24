import {
  bookingMailExampleFor,
  confirmationRuleKey,
  formatReservationMail,
  isConfirmationMailRule,
  type ReservationMailPayload,
} from "@masulino/contracts";
import { designedBinaryFiles, designedTextFiles } from "./designed-files";

export type MailImageMode = "cid" | "preview";

export type DesignedInline = {
  cid: string;
  filename: string;
  contentType: string;
  content: Buffer;
};

export type DesignedMail = {
  subject: string;
  text: string;
  html: string;
  images: DesignedInline[];
};

const systemFiles: Record<string, string> = {
  confirmation_comfort: "system/annahme-comfort.html",
  confirmation_deluxe: "system/annahme-deluxe.html",
  confirmation_kita: "system/annahme-kita.html",
  reminder: "system/erinnerung.html",
  rejection: "system/ablehnung.html",
  cancellation: "system/stornierung.html",
  intake: "system/eingang.html",
  reschedule: "system/verschiebung.html",
  application: "system/bewerbung.html",
};

export const birthdayMailExample = {
  anrede: "Frau",
  vorname: "Anna",
  nachname: "Beispiel",
  paket: "Deluxe",
  datum: "09.12.2026",
  zeitfenster: "14:30–17:30 Uhr",
  kind_name: "Mia",
  kind_alter: "7",
  kinder: "10",
  kleinkinder: "1",
  erwachsene: "8",
  erwachsenenZusatz: "ja",
  summeVorschau: "auf Anfrage",
};

export const kitaMailExample = {
  anrede: "Frau",
  ansprechpartner: "Anna Beispiel",
  einrichtung: "Kita Beispiel",
  art: "Kita",
  wunschtermin: "09.12.2026",
  zeitfenster: "09:00–13:00 Uhr",
  kinder: "18",
  paedagogen: "3",
  begleitpersonen: "1",
  summeVorschau: "auf Anfrage",
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function cidFor(path: string): string {
  return `mail-${path.replace(/[^a-z0-9]+/gi, "-")}@masulino`;
}

function fileBytes(path: string): { type: string; content: Buffer } {
  const file = designedBinaryFiles[path];
  if (!file) throw new Error(`Mailbild fehlt: ${path}`);
  return { type: file.type, content: Buffer.from(file.base64, "base64") };
}

function htmlFile(path: string): string {
  const html = designedTextFiles[path];
  if (!html) throw new Error(`Mailvorlage fehlt: ${path}`);
  return html;
}

function attachImages(html: string, paths: Map<string, string>, mode: MailImageMode): { html: string; images: DesignedInline[] } {
  const images: DesignedInline[] = [];
  const seen = new Set<string>();
  let next = html;
  for (const [from, path] of paths) {
    if (!next.includes(from)) continue;
    const file = fileBytes(path);
    const cid = cidFor(path);
    const href = mode === "preview" ? `data:${file.type};base64,${file.content.toString("base64")}` : `cid:${cid}`;
    next = next.replaceAll(from, href);
    if (mode === "cid" && !seen.has(cid)) {
      seen.add(cid);
      images.push({
        cid,
        filename: path.slice(path.lastIndexOf("/") + 1),
        contentType: file.type,
        content: file.content,
      });
    }
  }
  return { html: next, images };
}

function zipImageMap(html: string): Map<string, string> {
  const paths = new Map<string, string>();
  for (const match of html.matchAll(/src="([^"]+)"/g)) {
    const src = match[1] ?? "";
    if (src.startsWith("icons/mail-96/")) paths.set(src, `icons/${src.slice("icons/mail-96/".length)}`);
    if (src.startsWith("logo/mail/")) paths.set(src, `logo/${src.slice("logo/mail/".length)}`);
    if (src.startsWith("fotos/mail/")) paths.set(src, `fotos/${src.slice("fotos/mail/".length)}`);
    if (src.startsWith("deko/png/")) paths.set(src, src);
  }
  return paths;
}

function fillTokens(html: string, values: Record<string, string>, pattern: RegExp): string {
  return html.replace(pattern, (token, key: string) => escapeHtml(values[key] ?? token));
}

function dropEmptyLinkButton(html: string, link: string): string {
  if (link) return html;
  return html.replace(
    /<!-- Wenn \{Link\} leer ist[\s\S]*?<\/table>/,
    "",
  );
}

function dropEmptyReason(html: string, reason: string): string {
  if (reason) return html;
  return html.replace(
    /<!-- Wenn \{Grund\} leer ist[\s\S]*?<\/tr>/,
    "",
  );
}

function comfortRows(html: string, paket: string): string {
  if (paket !== "Comfort") return html;
  return html.replace(/<tr>[\s\S]*?<\/tr>/g, (row) => {
    if (
      row.includes("masulino-icon-teller-besteck")
      || row.includes("masulino-icon-getraenk")
      || row.includes("masulino-icon-geschenk")
      || row.includes("Ab 8 Kindern")
    ) {
      return "";
    }
    return row;
  });
}

function dropComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, "");
}

function euro(cents: number): string {
  const whole = Math.trunc(cents / 100).toLocaleString("de-DE");
  const fraction = String(Math.abs(cents % 100)).padStart(2, "0");
  return `${whole},${fraction} €`;
}

function countText(value: number | undefined): string {
  return typeof value === "number" ? String(value) : "";
}

function mailValues(payload: ReservationMailPayload): Record<string, string> {
  const filled = formatReservationMail(payload);
  const date = payload.localDate;
  const clock = /^\d{2}:\d{2}$/.test(payload.localTime) ? payload.localTime : "";
  const end = payload.localEndTime && /^\d{2}:\d{2}$/.test(payload.localEndTime) ? payload.localEndTime : "";
  const german = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`
    : date;
  const honoree = payload.honoreeName?.trim() ?? "";
  const age = payload.honoreeAge;
  return {
    Name: payload.organizerName,
    Buchung: payload.reference,
    Paket: payload.packageName,
    Termin: clock ? `${german} um ${clock} Uhr` : german,
    Datum: german,
    Grund: payload.reason?.trim() ?? "",
    Stelle: payload.position?.trim() ?? "",
    Link: payload.guestLink?.trim() ?? "",
    Zeitfenster: clock && end ? `${clock}–${end} Uhr` : clock ? `${clock} Uhr` : "",
    Kind: honoree && typeof age === "number" ? `${honoree}, ${age} Jahre` : honoree,
    Kinder: countText(payload.childrenCount),
    Kleinkinder: countText(payload.toddlerCount),
    Erwachsene: countText(payload.adultCount),
    ErwachsenenZusatz: payload.adultFlatRate ? "ja" : "nein",
    Summe: typeof payload.totalMinor === "number" ? euro(payload.totalMinor) : "",
    Einrichtung: payload.institution?.trim() || payload.organizerName,
    Art: payload.institutionKind?.trim() ?? "",
    Paedagogen: countText(payload.educators),
    Begleitpersonen: countText(payload.companions),
    subject: filled.subject,
  };
}

function systemFile(kind: string, packageName: string): string | undefined {
  if (kind === "confirmation") return systemFiles[confirmationRuleKey(packageName)];
  return systemFiles[kind];
}

export function renderSystemMail(
  payload: ReservationMailPayload,
  mode: MailImageMode = "cid",
): DesignedMail | null {
  const file = systemFile(payload.kind, payload.packageName);
  if (!file) return null;
  const values = mailValues(payload);
  let html = htmlFile(file);
  html = dropEmptyReason(html, values.Grund ?? "");
  html = dropEmptyLinkButton(html, values.Link ?? "");
  html = fillTokens(
    html,
    values,
    /\{(Name|Buchung|Paket|Termin|Datum|Grund|Stelle|Link|Zeitfenster|Kind|Kinder|Kleinkinder|Erwachsene|ErwachsenenZusatz|Summe|Einrichtung|Art|Paedagogen|Begleitpersonen)\}/g,
  );
  html = dropComments(html);
  const attached = attachImages(html, zipImageMap(htmlFile(file)), mode);
  const text = formatReservationMail(payload);
  return { subject: text.subject, text: text.text, html: attached.html, images: attached.images };
}

export function renderAccountMail(
  kind: "passwort" | "einladung",
  input: { name?: string; link: string },
  mode: MailImageMode = "cid",
): DesignedMail {
  const file = kind === "passwort" ? "system/passwort.html" : "system/einladung.html";
  const values = { Name: input.name ?? "", Link: input.link };
  let html = htmlFile(file);
  html = fillTokens(html, values, /\{(Name|Link)\}/g);
  html = dropComments(html);
  const attached = attachImages(html, zipImageMap(htmlFile(file)), mode);
  const text = kind === "passwort"
    ? [
        "Jemand hat ein neues Passwort für dieses Konto angefordert.",
        "Der Link gilt 30 Minuten und nur einmal.",
        "",
        input.link,
        "",
        "Wenn du das nicht warst, ignoriere diese Mail. Das bisherige Passwort bleibt gültig.",
      ].join("\n")
    : [
        `Hallo ${input.name ?? ""},`,
        "",
        "du bist eingeladen, den Arbeitsplatz von Masulino zu nutzen.",
        "Der Link gilt 7 Tage.",
        "",
        input.link,
        "",
        "Wenn du diese Einladung nicht erwartet hast, ignoriere diese Mail.",
      ].join("\n");
  return {
    subject: kind === "passwort" ? "Neues Passwort für Masulino" : "Einladung zu Masulino",
    text,
    html: attached.html,
    images: attached.images,
  };
}

export function previewPayload(kind: string): ReservationMailPayload {
  const guest = isConfirmationMailRule(kind) || kind === "reminder";
  return {
    ...bookingMailExampleFor(kind),
    kind,
    guestLink: guest ? "https://indoorspielplatz-wiesbaden.de/?buchung=beispiel" : undefined,
  };
}

export function renderPromoMail(
  kind: "birthday" | "kita",
  values: Record<string, string>,
  mode: MailImageMode = "cid",
): DesignedMail {
  const file = kind === "birthday" ? "promo/vorlage-geburtstag.html" : "promo/vorlage-kita.html";
  let html = htmlFile(file);
  if (kind === "birthday") html = comfortRows(html, values.paket ?? "");
  html = fillTokens(html, values, /\{\{([a-zA-Z_]+)\}\}/g);
  html = dropComments(html);
  const attached = attachImages(html, zipImageMap(htmlFile(file)), mode);
  const text = kind === "birthday"
    ? [
        `Hallo ${values.anrede ?? ""} ${values.vorname ?? ""} ${values.nachname ?? ""},`.replace(/\s+/g, " ").trim(),
        "",
        `Paket ${values.paket ?? ""}`,
        `Datum: ${values.datum ?? ""}`,
        `Zeitfenster: ${values.zeitfenster ?? ""}`,
        `Geburtstagskind: ${values.kind_name ?? ""}, ${values.kind_alter ?? ""} Jahre`,
      ].join("\n")
    : [
        `Hallo ${values.anrede ?? ""} ${values.ansprechpartner ?? ""},`.replace(/\s+/g, " ").trim(),
        "",
        values.einrichtung ?? "",
        `Wunschtermin: ${values.wunschtermin ?? ""}`,
        `Zeitfenster: ${values.zeitfenster ?? ""}`,
      ].join("\n");
  return {
    subject: kind === "birthday" ? "Eure Geburtstagsreservierung bei Masulino" : "Eure Gruppenanfrage bei Masulino",
    text,
    html: attached.html,
    images: attached.images,
  };
}
