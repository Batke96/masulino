"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { fetchMailSendPreview, type MailSendBadge, type MailSendPreview } from "@/lib/workspace/client";

import "./mail-send-pills.css";

function sentLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function MailSendPills({
  mails,
  empty = "dash",
}: {
  mails?: MailSendBadge[];
  empty?: "dash" | "none";
}) {
  const items = mails ?? [];
  const [preview, setPreview] = useState<MailSendPreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  async function open(id: string) {
    setOpenId(id);
    setFailed(false);
    setPreview(null);
    const next = await fetchMailSendPreview(id);
    if (!next) {
      setFailed(true);
      return;
    }
    setPreview(next);
  }

  function close() {
    setOpenId(null);
    setPreview(null);
    setFailed(false);
  }

  if (items.length === 0) return empty === "none" ? null : <span>—</span>;

  return (
    <>
      <span className="mail-send-pills">
        {items.map((mail) => (
          <button
            key={mail.id}
            type="button"
            className="pill"
            onClick={() => {
              void open(mail.id);
            }}
          >
            {mail.label}
          </button>
        ))}
      </span>
      <Dialog open={openId !== null} onOpenChange={(openDialog) => { if (!openDialog) close(); }}>
        <DialogContent showCloseButton={false} className="mail-send-preview sm:max-w-none">
          <header className="mail-send-preview-head">
            <DialogTitle>{preview?.label ?? "Mail"}</DialogTitle>
            <DialogClose className="icon-button" aria-label="Schließen">
              <X size={16} strokeWidth={1.8} aria-hidden="true" />
            </DialogClose>
          </header>
          <DialogDescription className="sr-only">
            Nachgebildete Systemmail aus dem gespeicherten Versand.
          </DialogDescription>
          {failed ? (
            <p role="alert">Die Mail ist gerade nicht erreichbar.</p>
          ) : preview ? (
            <div className="mail-send-preview-body">
              <p className="mail-send-preview-meta">
                An {preview.to} · {sentLabel(preview.sentAt)}
              </p>
              <p className="mail-template-subject">{preview.subject}</p>
              <p className="mail-template-body">{preview.text}</p>
              {preview.html ? (
                <iframe
                  className="mail-html-frame"
                  title="HTML-Vorschau"
                  sandbox="allow-popups allow-popups-to-escape-sandbox"
                  referrerPolicy="no-referrer"
                  srcDoc={preview.html}
                />
              ) : null}
            </div>
          ) : (
            <p aria-live="polite">Die Mail wird geladen.</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
