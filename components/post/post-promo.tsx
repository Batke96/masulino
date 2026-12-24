"use client";

import { useEffect, useRef, useState } from "react";
import { DataTable, type DataColumn } from "@/components/data-table";
import { Block } from "@/components/ui/block";
import { ActionButton, RowAction } from "@/components/ui/row-action";
import {
  describePostFailure,
  fetchPostAssets,
  postAssetHref,
  removePostAsset,
  savePostAsset,
  type PostAsset,
} from "@/lib/workspace/post-client";

async function filePayload(file: File): Promise<{ name: string; contentType: string; data: string }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { name: file.name, contentType: file.type, data: btoa(binary) };
}

export function PostPromo() {
  const [busy, setBusy] = useState(false);
  const [assets, setAssets] = useState<PostAsset[] | null>(null);
  const [assetNotice, setAssetNotice] = useState("Die Bilder werden geladen.");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void fetchPostAssets().then((result) => {
      if (!active) return;
      if (!result.ok) {
        setAssets([]);
        setAssetNotice(describePostFailure(result.error, result.details));
        return;
      }
      setAssets(result.data.assets);
      setAssetNotice("PNG, JPEG und SVG. Die Vorschau behält SVG, der Versand nimmt das PNG.");
    });
    return () => {
      active = false;
    };
  }, []);

  async function upload(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    const payload = await filePayload(file);
    const result = await savePostAsset(payload);
    setBusy(false);
    if (!result.ok) {
      setAssetNotice(describePostFailure(result.error, result.details));
      return;
    }
    setAssets((items) => {
      const next = (items ?? []).filter((item) => item.id !== result.data.asset.id && item.name !== result.data.asset.name);
      return [...next, result.data.asset].sort((left, right) => left.name.localeCompare(right.name, "de"));
    });
    setAssetNotice("Gespeichert.");
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true);
    const result = await removePostAsset(id);
    setBusy(false);
    if (!result.ok) {
      setAssetNotice(describePostFailure(result.error, result.details));
      return;
    }
    setAssets((items) => (items ?? []).filter((item) => item.id !== id));
    setAssetNotice("Entfernt.");
  }

  const columns: DataColumn<PostAsset>[] = [
    {
      id: "preview",
      label: "Bild",
      kind: "text",
      raw: (row) => row.name,
      text: (row) => row.name,
      render: (row) => <img className="post-asset-thumb" src={postAssetHref(row.id)} alt="" />,
    },
    { id: "name", label: "Name", kind: "text", raw: (row) => row.name, text: (row) => row.name },
    {
      id: "type",
      label: "Art",
      kind: "text",
      raw: (row) => row.contentType,
      text: (row) => (row.contentType === "image/svg+xml" ? "SVG" : row.contentType === "image/jpeg" ? "JPEG" : "PNG"),
    },
  ];

  return (
    <Block
      title="Bilder"
      count={assets?.length}
      actions={<ActionButton action="upload" variant="dark" onClick={() => fileRef.current?.click()} disabled={busy} />}
      note={assetNotice}
    >
      <input
        ref={fileRef}
        className="post-asset-file"
        type="file"
        accept="image/png,image/jpeg,image/svg+xml"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void upload(file);
        }}
      />
      {assets === null ? (
        <div className="empty-state" aria-live="polite">
          <h3>Bilder werden geladen.</h3>
        </div>
      ) : (
        <DataTable
          rows={assets}
          columns={columns}
          rowKey={(row) => row.id}
          empty={
            <div className="empty-state">
              <h3>Noch kein Bild</h3>
              <p>Hochgeladene PNG-, JPEG- und SVG-Dateien stehen hier zur Wiederverwendung.</p>
            </div>
          }
          actions={(row) => <RowAction action="remove" rowName={row.name} onClick={() => void remove(row.id)} />}
        />
      )}
    </Block>
  );
}
