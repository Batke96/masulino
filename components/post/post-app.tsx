"use client";

import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Mail } from "lucide-react";
import { ItMails } from "@/components/it/it-mails";
import { Block } from "@/components/ui/block";
import { GlideSelect } from "@/components/ui/glide-select";
import { PostComposeDesk } from "@/components/post/post-compose";
import { Postfach } from "@/components/post/postfach";

const areas = [
  { value: "inbox", label: "Postfach" },
  { value: "automatic", label: "Automatische Mails" },
  { value: "promo", label: "Werbemails" },
  { value: "dispatch", label: "Werbeversand" },
] as const;

type PostArea = (typeof areas)[number]["value"];

function isPostArea(value: string): value is PostArea {
  return areas.some((item) => item.value === value);
}

export function PostApp() {
  const [tab, setTab] = useState<PostArea>("inbox");
  const [areaSlot, setAreaSlot] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    setAreaSlot(document.getElementById("post-area-slot"));
  }, []);

  return (
    <div className="post-app">
      {areaSlot ? createPortal(
        <GlideSelect
          options={[...areas]}
          value={tab}
          onChange={(next) => {
            if (isPostArea(next)) setTab(next);
          }}
          showTags={false}
          variant="button"
          size="md"
          ariaLabel="Bereich"
          align="right"
        />,
        areaSlot,
      ) : null}
      {tab === "inbox" ? (
        <>
          <Postfach />
          <PostComposeDesk />
        </>
      ) : null}
      {tab === "automatic" ? <ItMails /> : null}
      {tab === "promo" ? (
        <Block title="Werbemails" note="Es wird nichts versendet.">
          <div className="empty-state">
            <Mail size={26} strokeWidth={1.8} />
            <h3>Noch keine Werbemail</h3>
            <p>Vorlagen für Aktionen stehen hier, sobald ein Versand angebunden ist.</p>
          </div>
        </Block>
      ) : null}
      {tab === "dispatch" ? (
        <Block title="Werbeversand" note="Es wird nichts versendet.">
          <div className="empty-state">
            <Mail size={26} strokeWidth={1.8} />
            <h3>Kein Versand angebunden</h3>
            <p>Ein Versand an Kontakte mit Freigabe ist hier nicht angeschlossen. Es geht keine E-Mail hinaus und es läuft kein Hintergrundjob.</p>
          </div>
        </Block>
      ) : null}
    </div>
  );
}
